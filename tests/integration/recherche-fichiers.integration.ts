import { afterAll, beforeAll, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setModuleEnabled } from "@/lib/modules/settings";
import { createItem } from "@/lib/items/items";
import { storeInVault } from "@/domains/documents/documents";
import { receiveThreads } from "@/domains/messages/bridge";
import { proposeFiling } from "@/domains/messages/media-filing";
import { relayBatchInput } from "@/domains/messages/threads";
import { searchFiles } from "@/domains/search/files";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 12B : recherche de fichiers et rangement, contre une vraie base. Données fictives. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const owner = { kind: "owner" } as const;
const mac = { kind: "token", scope: "messages", tokenId: "00000000-0000-4000-8000-000000000001" } as const;
const options = { keyring: () => keys };
const pdf = Buffer.from("%PDF-1.7 contrat fictif de la salle");
const other = Buffer.from("%PDF-1.7 autre contrat, meme poids!");
let docId = "";

async function mail(key: string, o: { subject: string; folder?: string; from?: string; context?: string; day?: string; files: object[] }) {
  const item = await createItem(
    db.pool,
    { kind: "mail", title: o.subject, source: "f", externalId: key, contextId: o.context ?? null },
    "connector:f",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, attachments, received_at)
     VALUES ($1, 'f', $2, $3, 'Élodie Fictive', $4, $5, $6, $7)`,
    [
      item.id,
      key,
      o.folder ?? "inbox",
      o.from ?? "elodie@salle.example.test",
      o.subject,
      JSON.stringify(o.files),
      `${o.day ?? "2026-02-01"}T10:00:00Z`,
    ],
  );
}
const file = (filename: string, size: number, mimeType = "application/pdf", inline = false) => ({
  id: filename,
  filename,
  mimeType,
  size,
  inline,
});
const receive = (chat: string, items: { id: string; minute: number; text?: string; media: object[] }[]) =>
  receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "f",
      backfill: false,
      chats: [{ id: chat, type: "group", title: `Groupe ${chat}` }],
      items: items.map((i) => ({
        chat,
        id: i.id,
        outgoing: false,
        sender: "Noa Fictif",
        timestamp: new Date(Date.UTC(2026, 2, 1, 9, i.minute)).toISOString(),
        sortKey: String(i.minute),
        text: i.text ?? "",
        kind: "media",
        media: i.media,
      })),
    }),
    "owner",
  );
const names = async (q: Parameters<typeof searchFiles>[2]) => (await searchFiles(db.pool, keys, q)).groups.map((g) => g.refs[0]!.name);

beforeAll(async () => {
  db = await createTestDatabase("recherche_fichiers");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('f', 'gmail', 'F', false, '{}')`);
  await mail("m1", {
    subject: "La salle",
    context: "tigerstorm",
    files: [file("Contrat_salle.pdf", pdf.length), file("logo.png", 10, "image/png", true)],
  });
  await mail("m2", { subject: "Photos d'été", folder: "sent", day: "2026-01-10", files: [file("plage.jpg", 900, "image/jpeg")] });
  await mail("m3", { subject: "Gagné !", folder: "spam", files: [file("contrat-piege.pdf", 5)] });
  docId = await storeInVault(
    db.pool,
    keys,
    { title: "Salle du club", category: "contrat", contextId: "tigerstorm" },
    { name: "contrat salle.pdf", bytes: pdf },
    "owner",
  );
  await storeInVault(
    db.pool,
    keys,
    { title: "Contrat de soins", category: "sante" },
    { name: "contrat-sante.pdf", bytes: Buffer.from("%PDF-1.7 s") },
    "owner",
  );
  await receive("!ouvert", [
    { id: "w1", minute: 1, media: [{ type: "file", name: "contrat salle.pdf", size: pdf.length, mime: "application/pdf" }] },
    { id: "w2", minute: 2, text: "Le vocal sur le contrat", media: [{ type: "audio", voice: true, duration: 4 }] },
  ]);
  await receive("!prive", [{ id: "p1", minute: 3, media: [{ type: "file", name: "contrat-secret.pdf", size: 44 }] }]);
  await receive("!exclu", [{ id: "x1", minute: 4, media: [{ type: "file", name: "contrat-exclu.pdf", size: 45 }] }]);
  for (const [day, set] of [
    [3, "private_mode = true"],
    [4, "excluded_at = now()"],
  ] as const)
    await db.pool.query(`UPDATE message_threads SET ${set} WHERE id = (SELECT thread_id FROM message_entries WHERE sort_key = $1)`, [
      String(day).padStart(40, "0"),
    ]);
});
afterAll(async () => {
  await db?.drop();
});

it("réunit un même fichier reçu par mail, par message et déjà rangé ; tait ce qui est protégé", async () => {
  const { groups, total } = await searchFiles(db.pool, keys, { q: "CONTRAT salle" });
  expect(total).toBe(1);
  expect(groups[0]!.refs.map((r) => r.place).sort()).toEqual(["WhatsApp", "documents", "mails"]);
  expect(groups[0]!.refs.find((r) => r.mail)!.mail!.importable).toBe(true);
  // Le vocal se trouve par le message qui l'accompagne ; privé, exclu, santé et indésirable n'apparaissent pas.
  const all = JSON.stringify(await searchFiles(db.pool, keys, { q: "contrat" }));
  expect(all).toContain("audio");
  expect(all).not.toMatch(/secret|exclu\.pdf|sante|piege|soins/);
});

it("filtre par personne, lieu, type, projet et dates ; ignore les images d'une signature", async () => {
  expect(await names({ from: "elodie" })).toEqual(["Contrat_salle.pdf"]);
  expect(await names({ from: "moi" })).toEqual(["plage.jpg"]);
  expect(await names({ kind: "image" })).toEqual(["plage.jpg"]);
  expect(await names({ place: "WhatsApp", kind: "pdf" })).toEqual(["contrat salle.pdf"]);
  expect(await names({ contextId: "tigerstorm", place: "mails" })).toEqual(["Contrat_salle.pdf"]);
  expect(await names({ since: "2026-01-10", until: "2026-01-10" })).toEqual(["plage.jpg"]);
  expect(await names({ q: "logo" })).toEqual([]);
  expect(await names({ q: "ete" })).toEqual(["plage.jpg"]);
});

it("un module coupé se dit, et ne montre rien", async () => {
  await setModuleEnabled(db.pool, "messages", false, "owner");
  const cut = await searchFiles(db.pool, keys, { q: "contrat" });
  expect(cut.notes).toEqual(["Messages : module coupé, rien n'y a été cherché."]);
  expect(cut.groups.flatMap((g) => g.refs).some((r) => r.message)).toBe(false);
  await setModuleEnabled(db.pool, "messages", true, "owner");
});

it("ranger une pièce : le double identique est vu et refusé, un contenu différent de même taille passe", async () => {
  expect(other.length).toBe(pdf.length);
  const bring = async (minute: number, bytes: Buffer) => {
    const entry = (
      await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE sort_key = $1`, [String(minute).padStart(40, "0")])
    ).rows[0]!;
    await db.pool.query(`DELETE FROM message_media_files`);
    const { file: asked } = await runAction(db.pool, owner, "messages.media.request", { entryId: entry.id, index: 0 }, {}, options);
    await runAction(db.pool, mac, "messages.media.store", { id: asked.id, bytes }, {}, options);
    return asked.id;
  };
  const same = await bring(1, pdf);
  expect(await proposeFiling(db.pool, keys, same)).toEqual({
    accepted: true,
    title: "contrat salle",
    contextId: null,
    duplicate: { id: docId, title: "Salle du club" },
  });
  const input = { title: "Contrat", category: "contrat" as const, contextId: "tigerstorm" };
  await expect(runAction(db.pool, owner, "messages.media.file", { id: same, ...input }, {}, options)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  const id = await bring(1, other);
  expect((await proposeFiling(db.pool, keys, id)).duplicate).toBeNull();
  const { documentId } = await runAction(db.pool, owner, "messages.media.file", { id, ...input }, {}, options);
  const row = await db.pool.query(
    `SELECT d.category, i.context_id FROM documents d JOIN items i ON i.id = d.item_id WHERE d.item_id = $1`,
    [documentId],
  );
  expect(row.rows[0]).toEqual({ category: "contrat", context_id: "tigerstorm" });
  // Un second clic retrouve maintenant ce document.
  await expect(runAction(db.pool, owner, "messages.media.file", { id, ...input }, {}, options)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(
    runAction(db.pool, { kind: "agent", agentId: "assistant" }, "messages.media.file", { id, ...input }, {}, options),
  ).rejects.toThrow();
  // Un son ne va pas dans Documents.
  expect((await proposeFiling(db.pool, keys, await bring(2, Buffer.from("OggS son fictif")))).accepted).toBe(false);
});
