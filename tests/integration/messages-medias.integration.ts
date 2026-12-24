import { afterAll, beforeAll, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { receiveThreads } from "@/domains/messages/bridge";
import { mediaFiles, pendingMedia, purgeMedia, readMedia, threadGallery } from "@/domains/messages/medias";
import { relayBatchInput } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 12A : pièces à la demande et galerie, contre une vraie base et une relève fictive. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const owner = { kind: "owner" } as const;
const mac = { kind: "token", scope: "messages", tokenId: "00000000-0000-4000-8000-000000000001" } as const;
const options = { keyring: () => keys };
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("photo fictive")]);
type Item = { id: string; minute: number; text?: string; sender?: string; outgoing?: boolean; deleted?: boolean; media?: object[] };

const receive = (items: Item[]) =>
  receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-m",
      backfill: false,
      chats: [{ id: "!fil:m", type: "group", title: "Équipe fictive" }],
      items: items.map((i) => ({
        chat: "!fil:m",
        id: i.id,
        outgoing: i.outgoing ?? false,
        sender: i.sender ?? "Lou Fictive",
        timestamp: new Date(Date.UTC(2026, 0, 2, 9, i.minute)).toISOString(),
        sortKey: String(1000 + i.minute),
        text: i.text ?? "",
        kind: i.media ? "media" : "text",
        media: i.media ?? [],
        deleted: i.deleted ?? false,
      })),
    }),
    "owner",
  );
const thread = async () => (await db.pool.query<{ id: string }>(`SELECT id FROM message_threads`)).rows[0]!.id;
const entry = async (minute: number) =>
  (await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE sort_key = $1`, [String(1000 + minute).padStart(40, "0")]))
    .rows[0]!.id;
const ask = async (minute: number, index = 0) =>
  runAction(db.pool, owner, "messages.media.request", { entryId: await entry(minute), index }, {}, options);
const names = async (query: Parameters<typeof threadGallery>[3]) =>
  (await threadGallery(db.pool, keys, await thread(), query)).items.map((i) => i.media?.name ?? i.url ?? i.media?.type);

beforeAll(async () => {
  db = await createTestDatabase("messages_medias");
  await receive([
    {
      id: "m1",
      minute: 1,
      text: "Voici l'été",
      media: [
        { type: "image", name: "plage.jpg", size: 1200 },
        { type: "file", name: "plan.pdf" },
      ],
    },
    { id: "m2", minute: 2, sender: "Noa Fictif", media: [{ type: "audio", voice: true, duration: 12 }] },
    { id: "m3", minute: 3, outgoing: true, media: [{ type: "image", name: "tente.jpg" }] },
    { id: "m4", minute: 4, text: "Vois https://camp.example.test/plan" },
    { id: "m5", minute: 5, media: [{ type: "video", name: "gros.mp4", size: 40_000_000 }] },
  ]);
});
afterAll(async () => {
  await db?.drop();
});

it("rien ne se demande d'avance ; une pièce demandée se dit à la relève sans révéler son nom", async () => {
  expect(await pendingMedia(db.pool, keys)).toEqual([]);
  const { file, relay } = await ask(1);
  expect(file).toMatchObject({ index: 0, status: "pending", kind: null });
  // Aucun agent 2.2 ne s'est encore annoncé.
  expect(relay).toBe("ancien");
  // Un second clic ne crée pas une seconde demande.
  expect((await ask(1)).file.id).toBe(file.id);
  const { files } = await runAction(db.pool, mac, "messages.media.list", {}, {}, options);
  expect(files).toEqual([
    { id: file.id, platform: "WhatsApp", chat: "!fil:m", sortKey: "1001".padStart(40, "0"), sentAt: "2026-01-02T09:01:00.000Z", index: 0 },
  ]);
});

it("le fichier arrive chiffré, se relit, et ne se remplace pas ; sans demande, il est refusé", async () => {
  const id = (await mediaFiles(db.pool, [await entry(1)])).get(await entry(1))![0]!.id;
  expect(await runAction(db.pool, mac, "messages.media.store", { id, bytes: png }, {}, options)).toEqual({ stored: true });
  const raw = (await db.pool.query<{ content: Buffer }>(`SELECT content FROM message_media_files WHERE id = $1`, [id])).rows[0]!.content;
  expect(raw.includes(Buffer.from("photo fictive"))).toBe(false);
  expect(await readMedia(db.pool, keys, id)).toEqual({ bytes: png, mime: "image/png", name: "plage.jpg" });
  expect(await runAction(db.pool, mac, "messages.media.store", { id, bytes: Buffer.from("autre") }, {}, options)).toEqual({
    stored: false,
  });
  expect((await ask(1)).file).toMatchObject({ id, status: "ready", kind: "image" });
});

it("un échec se dit et se redemande ; trop lourd, exclu ou disparu se refuse tout de suite", async () => {
  const { file } = await ask(2);
  await runAction(db.pool, mac, "messages.media.report", { results: [{ id: file.id, error: "expire" }] }, {}, options);
  expect((await mediaFiles(db.pool, [await entry(2)])).get(await entry(2))![0]).toMatchObject({ status: "failed", error: "expire" });
  expect((await ask(2)).file).toMatchObject({ status: "pending", error: null });
  await expect(ask(5)).rejects.toMatchObject({ code: "TOO_LARGE" });
  await expect(ask(1, 7)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await db.pool.query(`UPDATE message_threads SET excluded_at = now()`);
  await expect(ask(3)).rejects.toThrow(/exclue/);
  expect(await pendingMedia(db.pool, keys)).toEqual([]);
  await db.pool.query(`UPDATE message_threads SET excluded_at = NULL`);
  // Ni une IA, ni le jeton du Mac ne peuvent demander un fichier.
  for (const who of [mac, { kind: "agent", agentId: "assistant" } as const])
    await expect(runAction(db.pool, who, "messages.media.request", { entryId: await entry(3), index: 0 }, {}, options)).rejects.toThrow();
});

it("la galerie range, filtre sans accents ni majuscules, et pagine sans doublon", async () => {
  expect(await names({ tab: "photos" })).toEqual(["tente.jpg", "plage.jpg"]);
  expect(await names({ tab: "documents" })).toEqual(["plan.pdf"]);
  expect(await names({ tab: "vocaux" })).toEqual(["audio"]);
  expect(await names({ tab: "liens" })).toEqual(["https://camp.example.test/plan"]);
  expect(await names({ tab: "photos", q: "ETE" })).toEqual(["plage.jpg"]);
  expect(await names({ tab: "photos", author: "" })).toEqual(["tente.jpg"]);
  expect(await names({ tab: "photos", author: "Lou Fictive" })).toEqual(["plage.jpg"]);
  expect(await names({ tab: "photos", from: "2026-01-03" })).toEqual([]);
  expect(await names({ tab: "photos", from: "2026-01-02", to: "2026-01-02" })).toHaveLength(2);
  await receive(
    Array.from({ length: 45 }, (_, i) => ({ id: `s${i}`, minute: 100 + i, media: [{ type: "file", name: `serie-${i}.txt` }] })),
  );
  const first = await threadGallery(db.pool, keys, await thread(), { tab: "documents" });
  const second = await threadGallery(db.pool, keys, await thread(), { tab: "documents", before: first.next! });
  expect([first.items.length, second.items.length, second.next]).toEqual([40, 6, null]);
  expect(new Set([...first.items, ...second.items].map((i) => i.key)).size).toBe(46);
  expect(first.authors).toEqual(["Lou Fictive"]);
});

it("un message supprimé emporte son fichier ; les autres s'effacent après sept jours", async () => {
  await receive([{ id: "m1", minute: 1, deleted: true }]);
  expect((await mediaFiles(db.pool, [await entry(1)])).size).toBe(0);
  const { file } = await ask(3);
  await runAction(db.pool, mac, "messages.media.store", { id: file.id, bytes: png }, {}, options);
  await purgeMedia(db.pool);
  expect(await readMedia(db.pool, keys, file.id)).not.toBeNull();
  await db.pool.query(`UPDATE message_media_files SET received_at = now() - interval '8 days' WHERE id = $1`, [file.id]);
  await purgeMedia(db.pool);
  expect(await readMedia(db.pool, keys, file.id)).toBeNull();
  const events = await db.pool.query<{ p: string }>(`SELECT payload::text AS p FROM events WHERE type = 'messages.media_changed'`);
  expect(events.rows.length).toBeGreaterThan(3);
  expect(JSON.stringify(events.rows)).not.toMatch(/plage|tente|fil:m|Lou/);
});
