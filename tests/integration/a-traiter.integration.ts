import { afterAll, beforeAll, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { addDays, localDate } from "@/lib/time";
import { mailsNeedingAttention } from "@/domains/mail/attention";
import { setMailHandled } from "@/domains/mail/inbox";
import { snoozeMails } from "@/domains/mail/manage";
import { threadsNeedingReply } from "@/domains/messages/attention";
import { receiveThreads } from "@/domains/messages/bridge";
import { markThreadHandled } from "@/domains/messages/reading";
import { listThreads, relayBatchInput, setThreadPrivate } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 10B (12.4) : « À traiter » — un échange, une ligne, tous ses motifs ; rien n'est marqué lu. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const today = localDate();
let n = 0;

async function mail(
  subject: string,
  o: {
    type?: string;
    reply?: boolean;
    due?: string;
    urgency?: number;
    starred?: boolean;
    read?: boolean;
    bulk?: boolean;
    folder?: string;
    thread?: string;
    pdf?: boolean;
    hoursAgo?: number;
  } = {},
) {
  const key = `a-${++n}`;
  const item = await createItem(db.pool, { kind: "mail", title: subject, source: "mail-a", externalId: key }, "connector:mail-a");
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, is_starred, is_read, is_bulk, attachments, received_at)
     VALUES ($1, 'mail-a', $2, $3, $4, 'camille@example.test', $5, $6, $7, $8, $9, now() - make_interval(hours => $10))`,
    [
      item.id,
      key,
      o.thread ?? key,
      o.folder ?? "inbox",
      subject,
      o.starred ?? false,
      o.read ?? false,
      o.bulk ?? false,
      JSON.stringify(o.pdf ? [{ id: "x", filename: "contrat.pdf", mimeType: "application/pdf", size: 10, inline: false }] : []),
      o.hoursAgo ?? 1,
    ],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply, due_on) VALUES ($1, 'done', $2, $3, 'rules', $4, $5)`,
    [item.id, o.type ?? "info", o.urgency ?? 2, o.reply ?? false, o.due ?? null],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase();
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-a', 'gmail', 'A', true, '{}')`);
});
afterAll(() => db.drop());

it("un mail à plusieurs motifs n'apparaît qu'une fois, l'échéance du jour d'abord, sans rien marquer lu", async () => {
  const plain = await mail("Bonjour");
  const news = await mail("Lettre", { type: "newsletter", bulk: true, pdf: true });
  const reply = await mail("Peux-tu confirmer", { reply: true, urgency: 3, hoursAgo: 30 });
  const all = await mail("Réunion et facture", { type: "facture", reply: true, due: today, starred: true, pdf: true });
  const later = await mail("Échéance lointaine", { due: addDays(today, 40) });
  const rows = await mailsNeedingAttention(db.pool, today);
  expect(rows.map((r) => r.id)).toEqual([all, reply]);
  expect(rows[0]!.reasons).toEqual(["reply", "due", "bill", "important", "document"]);
  for (const id of [plain, news, later]) expect(rows.map((r) => r.id)).not.toContain(id);
  const read = await db.pool.query(`SELECT count(*)::int AS n FROM mail_messages WHERE is_read`);
  expect(read.rows[0].n).toBe(0);
  await setMailHandled(db.pool, all, true, owner);
  await setMailHandled(db.pool, reply, true, owner);
  expect(await mailsNeedingAttention(db.pool, today)).toEqual([]);
});

it("un fil ne donne qu'une ligne ; déjà répondu ou mis en attente, il ne réclame plus de réponse", async () => {
  await mail("Question", { reply: true, thread: "fil-q", hoursAgo: 5 });
  const second = await mail("Re: Question", { reply: true, thread: "fil-q", hoursAgo: 3 });
  expect((await mailsNeedingAttention(db.pool, today)).map((r) => r.id)).toEqual([second]);
  await mail("Re: Question", { thread: "fil-q", folder: "sent", hoursAgo: 1 });
  expect(await mailsNeedingAttention(db.pool, today)).toEqual([]);
  const other = await mail("Autre", { reply: true });
  await snoozeMails(db.pool, { mailIds: [other], until: new Date(Date.now() + 86_400_000).toISOString() }, owner);
  expect(await mailsNeedingAttention(db.pool, today)).toEqual([]);
});

it("les messages : non lus ou questions en direct, jamais une conversation privée ni un groupe bavard", async () => {
  const say = (chat: string, text: string, o: { group?: boolean; outgoing?: boolean } = {}) =>
    receiveThreads(
      db.pool,
      keys,
      relayBatchInput.parse({
        version: 2,
        platform: "WhatsApp",
        account: "compte-a",
        backfill: false,
        chats: [{ id: chat, type: o.group ? "group" : "single", title: chat }],
        items: [
          {
            chat,
            id: `m${++n}`,
            outgoing: o.outgoing ?? false,
            sender: "Noa",
            timestamp: new Date(Date.now() - 60_000).toISOString(),
            sortKey: String(1000 + n),
            text,
          },
        ],
      }),
      owner,
    );
  await say("Direct", "Tu viens samedi ? Code 123456 de connexion");
  await say("Groupe", "Qui vient ?", { group: true });
  await say("Répondu", "Merci", { outgoing: true });
  await say("Privé", "Secret ?");
  const secret = (await listThreads(db.pool, keys)).threads.find((t) => t.title === "Privé")!;
  await setThreadPrivate(db.pool, { id: secret.id, value: true }, owner);
  const rows = await threadsNeedingReply(db.pool, keys);
  expect(rows.map((r) => r.title)).toEqual(["Direct"]);
  expect(rows[0]!.reasons).toEqual(["unread", "question"]);
  expect(rows[0]!.excerpt).not.toContain("123456");
  const direct = (await listThreads(db.pool, keys)).threads.find((t) => t.title === "Direct")!;
  expect(direct.unread).toBe(1);

  // « Traité » : la conversation quitte la liste sans être marquée lue, et revient au prochain message reçu.
  await markThreadHandled(db.pool, { threadId: direct.id }, owner);
  expect(await threadsNeedingReply(db.pool, keys)).toEqual([]);
  const after = (await listThreads(db.pool, keys)).threads.find((t) => t.title === "Direct")!;
  expect(after.handled).toBe(true);
  expect(after.unread).toBe(1);
  await db.pool.query("UPDATE message_threads SET handled_at = now() - interval '1 hour' WHERE id = $1", [direct.id]);
  await say("Direct", "Et dimanche ?");
  expect((await threadsNeedingReply(db.pool, keys)).map((r) => r.title)).toEqual(["Direct"]);
  await expect(markThreadHandled(db.pool, { threadId: "00000000-0000-4000-8000-000000000000" }, owner)).rejects.toThrow("introuvable");
});
