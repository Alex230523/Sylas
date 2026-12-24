import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { runAction } from "@/actions/run";
import { createPerson } from "@/domains/crm/people";
import { setMailCategories } from "@/domains/mail/categories";
import { conversationCounts, effectiveCategories, getConversation, listConversations } from "@/domains/mail/conversations";
import { updateRemoteFlags } from "@/domains/mail/mailbox";
import { pushMailOutbox, type MailRemote } from "@/domains/mail/outbox";
import { flagSyncStates, setMailRead, setMailStarred } from "@/domains/mail/reading";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Les Mails par conversation et la lecture synchronisée (Communication V7, étape 05A : M5, M6, M7), contre une
 * vraie base et un faux fournisseur qui note ce qu'on lui demande. Données fictives (example.test).
 */
let db: TestDatabase;
const owner = "owner" as const;
const agent = { kind: "agent", agentId: "assistant" } as const;
const ids: Record<string, string> = {};

async function mail(
  key: string,
  input: {
    thread?: string;
    folder?: string;
    from?: string;
    subject?: string;
    snippet?: string;
    minutes: number;
    read?: boolean;
    starred?: boolean;
    type?: string | null;
    contextId?: string | null;
  },
) {
  const item = await createItem(
    db.pool,
    { kind: "mail", title: input.subject ?? key, source: "e2e-mails", externalId: key, contextId: input.contextId ?? null },
    "connector:e2e-mails",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, snippet, body_text,
                                attachments, received_at, is_read, is_starred)
     VALUES ($1, 'mails-fictifs', $2, $3, $4, 'Expéditeur fictif', $5, $6, $7, 'Corps fictif.', '[]',
             now() - make_interval(mins => $8), $9, $10)`,
    [
      item.id,
      key,
      input.thread ?? null,
      input.folder ?? "inbox",
      input.from ?? "expediteur@example.test",
      input.subject ?? key,
      input.snippet ?? "",
      input.minutes,
      input.read ?? false,
      input.starred ?? false,
    ],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', $2, 1, 'rules', false)`,
    [item.id, input.type ?? "info"],
  );
  ids[key] = item.id;
  return item.id;
}

const outbox = async (mailId: string) =>
  (
    await db.pool.query<{ operation: string; status: string }>(
      `SELECT operation, status FROM mail_outbox WHERE mail_item_id = $1 ORDER BY id`,
      [mailId],
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDatabase("mails_lecture");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mails-fictifs', 'gmail', 'Gmail fictif', false, '{"address":"alex@example.test","provider":"google"}')`,
  );
  // Un fil de trois messages (le dernier est la réponse d'Alex), un mail seul, une newsletter, un indésirable.
  await mail("fil-1", { thread: "t-1", subject: "Salle du tournoi", minutes: 30, read: true });
  await mail("fil-2", { thread: "t-1", subject: "Re: Salle du tournoi", minutes: 20 });
  await mail("fil-3", { thread: "t-1", subject: "Re: Salle du tournoi", minutes: 10, folder: "sent", read: true });
  await mail("facture", { subject: "Votre facture fictive", minutes: 40, type: "facture", contextId: "tigerstorm" });
  await mail("lettre", { subject: "Les nouvelles du mois", minutes: 50, type: "newsletter", from: "lettre@example.test" });
  await mail("code", { subject: "Votre code de connexion", snippet: "Votre code est 482913, valable 10 minutes.", minutes: 5 });
  await mail("spam", { thread: "t-1", subject: "Re: Salle du tournoi", minutes: 1, folder: "spam" });
});
afterAll(async () => {
  await db?.drop();
});

describe("Liste par conversation (M6)", () => {
  it("une ligne par fil, regroupée par compte et identifiant de fil, jamais par l'objet seul", async () => {
    const { rows } = await listConversations(db.pool, { view: "tout" });
    const thread = rows.find((r) => r.subject === "Re: Salle du tournoi")!;
    expect(rows.filter((r) => r.subject.includes("Salle du tournoi"))).toHaveLength(1);
    expect(thread).toMatchObject({ mailId: ids["fil-3"], messages: 3, unread: 1, unreadIds: [ids["fil-2"]] });
    // Les indésirables ne comptent ni dans la liste ni dans le nombre de messages.
    expect(rows.some((r) => r.mailId === ids.spam)).toBe(false);
  });

  it("Lus / Non lus filtrent la vue ; le fil ouvert reste dans « Non lus » même devenu lu", async () => {
    const unread = await listConversations(db.pool, { view: "tout", segment: "non-lus" });
    expect(unread.rows.map((r) => r.subject)).toContain("Re: Salle du tournoi");
    expect(unread.rows.map((r) => r.subject)).not.toContain("Salle du tournoi");
    const read = await listConversations(db.pool, { view: "tout", segment: "lus" });
    expect(read.rows.map((r) => r.subject)).not.toContain("Re: Salle du tournoi");
    await db.pool.query(`UPDATE mail_messages SET is_read = true WHERE item_id = $1`, [ids.facture]);
    const kept = await listConversations(db.pool, { view: "tout", segment: "non-lus", keepMailId: ids.facture });
    expect(kept.rows.map((r) => r.mailId)).toContain(ids.facture);
    await db.pool.query(`UPDATE mail_messages SET is_read = false WHERE item_id = $1`, [ids.facture]);
  });

  it("masque un code temporaire dans l'aperçu, pas dans le lecteur", async () => {
    const { rows } = await listConversations(db.pool, { view: "tout", q: "connexion" });
    expect(rows[0]!.snippet).toBe("Votre code est ••••••, valable 10 minutes.");
    const detail = await getConversation(db.pool, ids.code!);
    expect(detail!.messages[0]!.bodyText).toBe("Corps fictif.");
  });
});

describe("Vues et classement (M5)", () => {
  it("la boîte écarte les newsletters, sauf d'un expéditeur favori ; elles restent dans leur catégorie", async () => {
    const inbox = async () => (await listConversations(db.pool, { view: "boite" })).rows.map((r) => r.mailId);
    expect(await inbox()).not.toContain(ids.lettre);
    expect((await listConversations(db.pool, { view: "tout", categoryId: "newsletters" })).rows.map((r) => r.mailId)).toEqual([ids.lettre]);
    const person = await createPerson(
      db.pool,
      { inICloud: false, givenName: "Lettre", familyName: "Fictive", emails: [{ label: null, value: "lettre@example.test" }] },
      owner,
    );
    await db.pool.query(`UPDATE crm_people SET favorite_at = now() WHERE item_id = $1`, [person.id]);
    expect(await inbox()).toContain(ids.lettre);
  });

  it("une catégorie vient du tri ou d'Alex ; décochée, elle ne revient pas", async () => {
    const factures = async () => (await listConversations(db.pool, { view: "tout", categoryId: "factures" })).rows.map((r) => r.mailId);
    expect(await factures()).toEqual([ids.facture]);
    expect(await effectiveCategories(db.pool, ids.facture!)).toEqual(["factures"]);
    await setMailCategories(db.pool, { mailId: ids.facture!, categoryIds: ["administratif"] }, owner);
    expect(await factures()).toEqual([]);
    expect(await effectiveCategories(db.pool, ids.facture!)).toEqual(["administratif"]);
    // Une vue ne déplace rien : le mail est toujours dans la boîte et dans son projet.
    expect((await listConversations(db.pool, { view: "boite" })).rows.map((r) => r.mailId)).toContain(ids.facture);
    expect((await listConversations(db.pool, { view: "tout", projectId: "tigerstorm" })).rows.map((r) => r.mailId)).toEqual([ids.facture]);
  });

  it("Important ne compte que les fils étoilés à la main", async () => {
    expect((await conversationCounts(db.pool)).important).toBe(0);
    await setMailStarred(db.pool, { mailIds: [ids["fil-2"]!], starred: true }, owner);
    expect((await listConversations(db.pool, { view: "important" })).rows.map((r) => r.subject)).toEqual(["Re: Salle du tournoi"]);
    expect((await conversationCounts(db.pool)).important).toBe(1);
  });
});

describe("Lecture synchronisée (M7)", () => {
  it("marquer lu change SYLAS et met l'opération en file ; l'inverse en attente s'annule sans aller-retour", async () => {
    const id = ids["fil-2"]!;
    expect(await setMailRead(db.pool, { mailIds: [id], read: true, origin: "vue" }, owner)).toEqual({ changed: 1, queued: 1 });
    expect(await outbox(id)).toEqual([
      { operation: "star", status: "pending" },
      { operation: "mark_read", status: "pending" },
    ]);
    expect((await flagSyncStates(db.pool, [id])).get(id)).toEqual({ state: "pending", error: null });
    // Remis non lu avant que le fournisseur n'ait vu « lu » : rien à lui dire.
    expect(await setMailRead(db.pool, { mailIds: [id], read: false }, owner)).toEqual({ changed: 1, queued: 0 });
    expect((await outbox(id)).filter((o) => o.operation.startsWith("mark"))).toEqual([{ operation: "mark_read", status: "cancelled" }]);
    // Déjà dans l'état demandé : aucune écriture, aucun événement de plus.
    expect(await setMailRead(db.pool, { mailIds: [id], read: false }, owner)).toEqual({ changed: 0, queued: 0 });
    const events = await listEvents(db.pool, { type: "mail.read_changed" });
    expect(events.map((e) => e.payload)).toEqual(
      expect.arrayContaining([
        { read: true, origin: "vue", mails: 1, queued: 1 },
        { read: false, origin: "geste", mails: 1, queued: 0 },
      ]),
    );
  });

  it("une relève qui rapporte l'ancien état ne fait pas régresser une marque en attente", async () => {
    const id = ids.facture!;
    await setMailRead(db.pool, { mailIds: [id], read: true }, owner);
    await updateRemoteFlags(db.pool, "mails-fictifs", "facture", { folder: "inbox", labels: [], isRead: false, isStarred: false });
    expect((await db.pool.query(`SELECT is_read FROM mail_messages WHERE item_id = $1`, [id])).rows[0]).toEqual({ is_read: true });
  });

  it("la boîte d'envoi transmet lu, non lu et étoile au fournisseur, puis confirme", async () => {
    const calls: string[] = [];
    const remote: MailRemote = {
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
    await setMailRead(db.pool, { mailIds: [ids["fil-1"]!], read: false }, owner);
    const result = await pushMailOutbox(db.pool, "mails-fictifs", async () => remote, { actor: owner });
    expect(result).toEqual({ pushed: 3, failed: 0 });
    expect(calls.sort()).toEqual(["lu facture", "non lu fil-1", "étoile fil-2"].sort());
    expect((await flagSyncStates(db.pool, [ids["fil-2"]!])).get(ids["fil-2"]!)!.state).toBe("synced");
    expect((await db.pool.query(`SELECT is_read FROM mail_messages WHERE item_id = $1`, [ids["fil-1"]])).rows[0]).toEqual({
      is_read: false,
    });
  });

  it("un mail supprimé chez le fournisseur change dans SYLAS seulement ; une IA ne marque jamais lu", async () => {
    await db.pool.query(`UPDATE mail_messages SET removed_remotely_at = now() WHERE item_id = $1`, [ids.lettre]);
    expect(await setMailRead(db.pool, { mailIds: [ids.lettre!], read: true }, owner)).toEqual({ changed: 1, queued: 0 });
    await expect(runAction(db.pool, agent, "mail.read.set", { mailIds: [ids.code!], read: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, agent, "mail.star.set", { mailIds: [ids.code!], starred: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("Fil ouvert (M6)", () => {
  it("du plus ancien au plus récent, dans son compte, sans les indésirables", async () => {
    const conversation = await getConversation(db.pool, ids["fil-1"]!);
    expect(conversation!.messages.map((m) => m.itemId)).toEqual([ids["fil-1"], ids["fil-2"], ids["fil-3"]]);
    const fromSpam = await getConversation(db.pool, ids.spam!);
    expect(fromSpam!.messages.map((m) => m.itemId)).toContain(ids.spam);
  });
});
