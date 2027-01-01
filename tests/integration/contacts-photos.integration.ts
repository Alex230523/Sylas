import { afterAll, beforeAll, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listFavorites, searchDirectory } from "@/domains/crm/directory";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { applyRemoteCard, createPerson } from "@/domains/crm/people";
import { photoOf, photosByEmail, photosByName, photosOf, readPhoto, readStoredPhotos } from "@/domains/crm/photos";
import { withTransaction } from "@/lib/db";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Étape 14B, contre une vraie base : la photo d'une personne. Images d'un pixel, fiches fictives. */
let db: TestDatabase;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const png = Buffer.from(PNG, "base64");
/** Des octets différents, au même début d'image. */
const variant = (n: number) => Buffer.concat([png, Buffer.from([n])]);
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = { kind: "owner" }) =>
  runAction(db.pool, actor, name, input as never) as Promise<never>;
const person = async (givenName: string, email?: string) =>
  (
    await createPerson(
      db.pool,
      { givenName, familyName: "Fictive", inICloud: false, emails: email ? [{ label: null, value: email }] : [] },
      "owner",
    )
  ).id;
let book = "";
const vcard = (photo: Buffer | null) =>
  `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:u-lou\r\nFN:Lou Fictive\r\nN:Fictive;Lou;;;\r\n${photo ? `PHOTO;ENCODING=b;TYPE=PNG:${photo.toString("base64")}\r\n` : ""}END:VCARD\r\n`;
const receive = async (photo: Buffer | null, etag: string) => {
  await withTransaction(db.pool, (client) =>
    applyRemoteCard(
      client,
      { id: book, connectorId: "carnet-p" },
      { href: "/lou.vcf", etag, vcard: vcard(photo) } as never,
      "connector:carnet-p",
    ),
  );
  return (await db.pool.query<{ item_id: string }>("SELECT item_id FROM crm_people WHERE href = '/lou.vcf'")).rows[0]!.item_id;
};

beforeAll(async () => {
  db = await createTestDatabase("contacts_photos");
  await db.pool.query("INSERT INTO connectors (id, kind, label, enabled) VALUES ('carnet-p', 'icloud-carddav', 'Carnet', true)");
  book = (
    await db.pool.query(
      "INSERT INTO crm_address_books (connector_id, remote_url, display_name) VALUES ('carnet-p', 'https://carnet.example.test/', 'Carnet') RETURNING id",
    )
  ).rows[0].id;
});
afterAll(async () => {
  await db?.drop();
});

it("celle d'iCloud est lue, suivie et retirée avec sa carte ; celle d'Alex l'emporte puis la rend", async () => {
  const lou = await receive(png, "1");
  expect(await photoOf(db.pool, lou)).toMatchObject({ url: expect.stringMatching(/\/photo\?v=[0-9a-f]{16}$/), chosen: false });
  const first = (await photoOf(db.pool, lou)).url;
  await receive(variant(1), "2");
  expect((await photoOf(db.pool, lou)).url).not.toBe(first);

  await act("crm.photo.set", { id: lou, bytes: variant(2) });
  expect((await photoOf(db.pool, lou)).chosen).toBe(true);
  expect((await readPhoto(db.pool, lou))!.bytes.equals(variant(2))).toBe(true);
  // Rien ne part vers iCloud.
  expect((await db.pool.query("SELECT 1 FROM crm_contact_outbox")).rowCount).toBe(0);

  await act("crm.photo.remove", { id: lou });
  expect((await readPhoto(db.pool, lou))!.bytes.equals(variant(1))).toBe(true);
  await expect(act("crm.photo.remove", { id: lou })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await receive(null, "3");
  expect(await photoOf(db.pool, lou)).toEqual({ url: null, chosen: false });
});

it("les fiches relevées avant cette étape sont relues une seule fois", async () => {
  const lou = await receive(png, "4");
  await db.pool.query("DELETE FROM crm_person_photos");
  await db.pool.query("UPDATE crm_people SET photo_read = false WHERE item_id = $1", [lou]);
  expect(await readStoredPhotos(db.pool)).toBe(1);
  expect((await photosOf(db.pool, [lou])).size).toBe(1);
  expect(await readStoredPhotos(db.pool)).toBe(0);
});

it("refuse ce qui n'est pas une image, un fichier trop lourd, une fiche absente et un agent", async () => {
  const id = await person("Refus");
  await expect(act("crm.photo.set", { id, bytes: Buffer.from("<svg onload=alert(1)>") })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  const heavy = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]);
  await expect(act("crm.photo.set", { id, bytes: heavy })).rejects.toMatchObject({ code: "TOO_LARGE" });
  await expect(act("crm.photo.set", { id: "11111111-1111-4111-8111-111111111111", bytes: png })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await expect(act("crm.photo.set", { id, bytes: png }, { kind: "agent", agentId: "assistant" })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});

it("annuaire, favoris et mails : par fiche ou par adresse exacte, jamais quand deux fiches la partagent", async () => {
  const [solo, twinA] = [await person("Solo", "solo@example.test"), await person("Jumelle A", "foyer@example.test")];
  await person("Jumelle B", "foyer@example.test");
  for (const id of [solo, twinA]) await act("crm.photo.set", { id, bytes: png });
  await db.pool.query("UPDATE crm_people SET favorite_at = now() WHERE item_id = $1", [solo]);
  expect((await listFavorites(db.pool))[0]!.photo).toContain(solo);
  const people = (await searchDirectory(db.pool, { q: "Jumelle" })).people;
  expect(people.map((p) => Boolean(p.photo))).toEqual([true, false]);
  const found = await photosByEmail(db.pool, ["Solo@example.test", "foyer@example.test", null, "inconnu@example.test"]);
  expect([...found.keys()]).toEqual(["solo@example.test"]);
  await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [solo]);
  expect(await readPhoto(db.pool, solo)).toBeNull();
  expect((await photosByEmail(db.pool, ["solo@example.test"])).size).toBe(0);
});

it("portrait d'un groupe : par nom exact, casse et accents ignorés, jamais quand deux fiches portent ce nom", async () => {
  const [zoe, twin, bare] = [await person("Zoé-Mosaïque"), await person("Camille-Mosaïque"), await person("Nue-Mosaïque")];
  const other = await person("Camille-Mosaïque");
  for (const id of [zoe, twin, other]) await act("crm.photo.set", { id, bytes: png });
  const found = await photosByName(db.pool, [
    "zoe-mosaique fictive",
    " Zoé-Mosaïque Fictive ",
    "Camille-Mosaïque Fictive",
    "Nue-Mosaïque Fictive",
    "Inconnue Fictive",
    null,
  ]);
  // La clé est le nom demandé ; l'homonyme, la fiche sans photo et l'inconnue ne montrent rien.
  expect([...found.keys()].sort()).toEqual(["Zoé-Mosaïque Fictive", "zoe-mosaique fictive"]);
  expect(found.get("zoe-mosaique fictive")).toContain(zoe);
  expect(bare).toBeTruthy();
  // L'homonyme archivé, il ne reste qu'une fiche de ce nom : sa photo revient.
  await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [other]);
  expect((await photosByName(db.pool, ["Camille-Mosaïque Fictive"])).get("Camille-Mosaïque Fictive")).toContain(twin);
  await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [zoe]);
  expect((await photosByName(db.pool, ["Zoé-Mosaïque Fictive"])).size).toBe(0);
  expect((await photosByName(db.pool, [])).size).toBe(0);
});

it("une fusion donne sa photo à la fiche qui n'en a pas ; l'annuler la rend", async () => {
  const [keep, drop] = [await person("Gardée"), await person("Fondue")];
  await act("crm.photo.set", { id: drop, bytes: variant(7) });
  const merged = await mergePeople(db.pool, { keepId: keep, dropId: drop } as never, "owner");
  expect((await readPhoto(db.pool, keep))!.bytes.equals(variant(7))).toBe(true);
  await undoMerge(db.pool, merged.mergeId, "owner");
  expect(await readPhoto(db.pool, keep)).toBeNull();
  expect((await readPhoto(db.pool, drop))!.bytes.equals(variant(7))).toBe(true);
});
