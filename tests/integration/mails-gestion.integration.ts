import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { listAudit } from "@/lib/audit/audit";
import { runAction } from "@/actions/run";
import { listConversations } from "@/domains/mail/conversations";
import { updateRemoteFlags } from "@/domains/mail/mailbox";
import { manageMails, pendingUndo, snoozeMails, snoozeOf, undoGroup, UNDO_SECONDS } from "@/domains/mail/manage";
import { pushMailOutbox, type MailRemote } from "@/domains/mail/outbox";
import { setMailRead } from "@/domains/mail/reading";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Gestion des conversations (Communication V7, étape 05B : M6, M7) contre une vraie base et un faux fournisseur :
 * gestes groupés annulables 20 secondes (validés à 19 s et après l'échéance, horloge simulée), corbeille et
 * restauration, file regroupée par compte, mise en attente qui revient une fois. Données fictives.
 */
let db: TestDatabase;
const owner = "owner" as const;
const agent = { kind: "agent", agentId: "assistant" } as const;
const ids: Record<string, string> = {};
const at = (seconds: number) => new Date(Date.now() + seconds * 1000);

async function mail(key: string, input: { connector?: string; thread?: string; folder?: string; minutes: number; read?: boolean }) {
  const connector = input.connector ?? "gestion-a";
  const item = await createItem(db.pool, { kind: "mail", title: key, source: "e2e-gestion", externalId: key }, `connector:${connector}`);
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, body_text, attachments, received_at, is_read)
     VALUES ($1, $2, $3, $4, $5, 'expediteur@example.test', $3, 'Corps fictif.', '[]', now() - make_interval(mins => $6), $7)`,
    [item.id, connector, key, input.thread ?? null, input.folder ?? "inbox", input.minutes, input.read ?? false],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'action', 2, 'rules', true)`,
    [item.id],
  );
  ids[key] = item.id;
}

const folderOf = async (key: string) =>
  (await db.pool.query<{ folder: string }>(`SELECT folder FROM mail_messages WHERE item_id = $1`, [ids[key]])).rows[0]!.folder;
const pending = async (key: string) =>
  (
    await db.pool.query<{ operation: string; previous_folder: string | null }>(
      `SELECT operation, previous_folder FROM mail_outbox WHERE mail_item_id = $1 AND status = 'pending' ORDER BY id`,
      [ids[key]],
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDatabase("mails_gestion");
  for (const id of ["gestion-a", "gestion-b"])
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', $1, false, '{"provider":"google"}')`,
      [id],
    );
  await mail("a1", { thread: "fil-a", minutes: 30 });
  await mail("a2", { thread: "fil-a", minutes: 20 });
  await mail("b1", { connector: "gestion-b", minutes: 10 });
  await mail("seul", { minutes: 5 });
});
afterAll(async () => {
  await db?.drop();
});

describe("Gestes annulables (M7)", () => {
  it("archiver : fait dans SYLAS tout de suite, en file pour le fournisseur après le délai, regroupé par compte", async () => {
    const result = await manageMails(db.pool, { mailIds: [ids.a1!, ids.a2!, ids.b1!], action: "archive" }, owner);
    expect(result).toMatchObject({ changed: 3, queued: { "gestion-a": 2, "gestion-b": 1 }, localOnly: 0 });
    expect(await folderOf("a1")).toBe("archive");
    expect(await pending("a1")).toEqual([{ operation: "archive", previous_folder: "inbox" }]);
    expect((await listConversations(db.pool, { view: "boite" })).rows.map((r) => r.mailId)).toEqual([ids.seul]);
    // Rien ne part avant l'échéance, même si le compte se synchronise.
    const calls: string[] = [];
    const remote = fakeRemote(calls);
    expect(await pushMailOutbox(db.pool, "gestion-a", async () => remote, { actor: owner })).toEqual({ pushed: 0, failed: 0 });
    // Une relève qui voit encore le mail dans la boîte ne le remet pas en place pendant le délai.
    await updateRemoteFlags(db.pool, "gestion-a", "a1", { folder: "inbox", labels: ["INBOX"], isRead: false, isStarred: false });
    expect(await folderOf("a1")).toBe("archive");

    const undo = await pendingUndo(db.pool);
    expect(undo).toMatchObject({ group: result.group, operations: 3, label: "3 mails archivés" });
    // À 19 secondes, l'annulation passe : tout revient, plus rien n'est en file.
    expect(await undoGroup(db.pool, result.group, owner, at(UNDO_SECONDS - 1))).toEqual({ undone: 3 });
    expect(await folderOf("a1")).toBe("inbox");
    expect(await pending("a1")).toEqual([]);
    expect(await pendingUndo(db.pool)).toBeNull();
  });

  it("après l'échéance, l'annulation est refusée et l'opération part une seule fois", async () => {
    const result = await manageMails(db.pool, { mailIds: [ids.seul!], action: "trash" }, owner);
    expect(await folderOf("seul")).toBe("trash");
    await expect(undoGroup(db.pool, result.group, owner, at(UNDO_SECONDS + 1))).rejects.toMatchObject({ code: "CONFLICT" });
    const calls: string[] = [];
    const later = at(UNDO_SECONDS + 1);
    expect(await pushMailOutbox(db.pool, "gestion-a", async () => fakeRemote(calls), { actor: owner, now: later })).toEqual({
      pushed: 1,
      failed: 0,
    });
    expect(await pushMailOutbox(db.pool, "gestion-a", async () => fakeRemote(calls), { actor: owner, now: later })).toEqual({
      pushed: 0,
      failed: 0,
    });
    expect(calls).toEqual(["corbeille seul"]);
    expect((await listAudit(db.pool, { limit: 20 })).some((e) => e.action === "mail.trash_requested")).toBe(true);
    // Restaurer depuis la corbeille : de retour dans la boîte, puis chez le fournisseur.
    await manageMails(db.pool, { mailIds: [ids.seul!], action: "restore" }, owner);
    expect(await folderOf("seul")).toBe("inbox");
    await pushMailOutbox(db.pool, "gestion-a", async () => fakeRemote(calls), { actor: owner, now: at(UNDO_SECONDS + 2) });
    expect(calls).toEqual(["corbeille seul", "restauré seul"]);
  });

  it("corbeille puis restauration avant le départ : rien n'est envoyé au fournisseur", async () => {
    await manageMails(db.pool, { mailIds: [ids.b1!], action: "trash" }, owner);
    await manageMails(db.pool, { mailIds: [ids.b1!], action: "restore" }, owner);
    expect(await folderOf("b1")).toBe("inbox");
    expect(await pending("b1")).toEqual([]);
  });

  it("un envoi qui a échoué n'est plus proposé à l'annulation et ne cache pas le geste suivant", async () => {
    const failed = await manageMails(db.pool, { mailIds: [ids.b1!], action: "archive" }, owner);
    const later = at(UNDO_SECONDS + 1);
    const broken = { ...fakeRemote([]), archive: async () => Promise.reject(new Error("fournisseur en panne (fictif)")) };
    expect(await pushMailOutbox(db.pool, "gestion-b", async () => broken, { actor: owner, now: later })).toEqual({ pushed: 0, failed: 1 });
    // Toujours en file, pour une nouvelle tentative dans plusieurs minutes : ce n'est plus un geste annulable.
    expect(await pending("b1")).toEqual([{ operation: "archive", previous_folder: "inbox" }]);
    expect(await pendingUndo(db.pool, later)).toBeNull();
    await expect(undoGroup(db.pool, failed.group, owner, later)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await folderOf("b1")).toBe("archive");
    // Le geste d'après est bien celui que la barre propose, et il s'annule.
    const next = await manageMails(db.pool, { mailIds: [ids.a1!], action: "archive" }, owner);
    expect(await pendingUndo(db.pool)).toMatchObject({ group: next.group, label: "1 mail archivé" });
    expect(await undoGroup(db.pool, next.group, owner)).toEqual({ undone: 1 });
    expect(await folderOf("a1")).toBe("inbox");
    // La nouvelle tentative finit par passer : la suite des tests repart d'une boîte propre.
    const calls: string[] = [];
    await pushMailOutbox(db.pool, "gestion-b", async () => fakeRemote(calls), { actor: owner, now: at(3600) });
    expect(calls).toEqual(["archive b1"]);
    await db.pool.query(`UPDATE mail_messages SET folder = 'inbox' WHERE item_id = $1`, [ids.b1]);
  });

  it("lu, non lu et Important groupés s'annulent aussi, en rétablissant l'état d'avant", async () => {
    const result = await manageMails(db.pool, { mailIds: [ids.a1!, ids.a2!], action: "read" }, owner);
    expect(result.changed).toBe(2);
    expect((await pending("a1")).map((p) => p.operation)).toEqual(["mark_read"]);
    await undoGroup(db.pool, result.group, owner);
    const flags = await db.pool.query<{ is_read: boolean }>(`SELECT is_read FROM mail_messages WHERE item_id = ANY($1)`, [
      [ids.a1, ids.a2],
    ]);
    expect(flags.rows.every((r) => !r.is_read)).toBe(true);
    const star = await manageMails(db.pool, { mailIds: [ids.a2!], action: "star" }, owner);
    expect(await pendingUndo(db.pool)).toMatchObject({ group: star.group, label: "1 mail marqué important" });
  });

  it("une IA ne range, ne jette ni n'annule rien à la place d'Alex", async () => {
    await expect(runAction(db.pool, agent, "mail.manage", { mailIds: [ids.seul!], action: "trash" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, agent, "mail.snooze", { mailIds: [ids.seul!], until: at(3600).toISOString() })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("Mise en attente (M6)", () => {
  it("retire le fil de la boîte jusqu'à l'instant choisi, le garde dans En attente et la recherche", async () => {
    await expect(snoozeMails(db.pool, { mailIds: [ids.a1!], until: at(-60) }, owner)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const { group } = await snoozeMails(db.pool, { mailIds: [ids.a1!], until: at(3600) }, owner);
    expect(group).not.toBeNull();
    const boite = async () => (await listConversations(db.pool, { view: "boite" })).rows.map((r) => r.mailId);
    expect(await boite()).not.toContain(ids.a2);
    const waiting = await listConversations(db.pool, { view: "en-attente" });
    expect(waiting.rows.map((r) => r.mailId)).toEqual([ids.a2]);
    expect(waiting.rows[0]!.snooze!.back).toBe(false);
    expect((await listConversations(db.pool, { view: "tout", q: "a2" })).rows.map((r) => r.mailId)).toEqual([ids.a2]);
    expect(await snoozeOf(db.pool, ids.a1!)).toBeInstanceOf(Date);
    // Annulable comme un autre geste.
    expect(await pendingUndo(db.pool)).toMatchObject({ group, label: "1 conversation mise en attente" });
  });

  it("revient une fois l'instant passé, signalé jusqu'à la lecture ; une nouvelle réponse le fait revenir aussitôt", async () => {
    await db.pool.query(`UPDATE mail_snoozes SET until = now() - interval '1 minute', created_at = now() - interval '2 hours'`);
    const back = (await listConversations(db.pool, { view: "boite" })).rows.find((r) => r.mailId === ids.a2)!;
    expect(back.snooze).toMatchObject({ back: true });
    await setMailRead(db.pool, { mailIds: [ids.a2!], read: true, origin: "vue" }, owner);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM mail_snoozes`)).rows[0]).toEqual({ n: 0 });

    await snoozeMails(db.pool, { mailIds: [ids.b1!], until: at(86_400) }, owner);
    expect((await listConversations(db.pool, { view: "boite" })).rows.map((r) => r.mailId)).not.toContain(ids.b1);
    await mail("b1-reponse", { connector: "gestion-b", minutes: 0 });
    await db.pool.query(`UPDATE mail_messages SET thread_id = 'b1' WHERE item_id = ANY($1)`, [[ids.b1, ids["b1-reponse"]]]);
    await db.pool.query(`UPDATE mail_snoozes SET thread_key = 'b1', created_at = now() - interval '1 minute'`);
    expect((await listConversations(db.pool, { view: "boite" })).rows.map((r) => r.mailId)).toContain(ids["b1-reponse"]);
  });
});

function fakeRemote(calls: string[]): MailRemote {
  return {
    alreadySent: async () => false,
    send: async () => ({ providerMessageId: null }),
    archive: async (p) => void calls.push(`archive ${p}`),
    markRead: async (p) => void calls.push(`lu ${p}`),
    markUnread: async (p) => void calls.push(`non lu ${p}`),
    setStarred: async (p, on) => void calls.push(`${on ? "étoile" : "sans étoile"} ${p}`),
    trash: async (p) => void calls.push(`corbeille ${p}`),
    untrash: async (p) => void calls.push(`restauré ${p}`),
    setSpam: async (p, on) => void calls.push(`${on ? "spam" : "pas spam"} ${p}`),
  };
}
