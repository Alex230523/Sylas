import { afterAll, beforeAll, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { addDays, localDate } from "@/lib/time";
import { createItem } from "@/lib/items/items";
import { mailsNeedingAttention } from "@/domains/mail/attention";
import { conversationCounts, listConversations } from "@/domains/mail/conversations";
import { importantSuggestions } from "@/domains/mail/important";
import { updateRemoteFlags } from "@/domains/mail/mailbox";
import { undoGroup } from "@/domains/mail/manage";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 11B (M5) : suggestions « Important » contre une vraie base. Données fictives. */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const today = localDate();
let n = 0;

async function mail(
  subject: string,
  o: {
    from?: string;
    type?: string;
    reply?: boolean;
    urgency?: number;
    due?: string;
    thread?: string;
    folder?: string;
    bulk?: boolean;
    context?: string;
    minutes?: number;
  } = {},
) {
  const key = `i-${++n}`;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: subject, source: "mail-i", externalId: key, contextId: o.context ?? null },
    "connector:mail-i",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, is_bulk, attachments, received_at)
     VALUES ($1, 'mail-i', $2, $3, $4, $5, $6, $7, '[]', now() - make_interval(mins => $8))`,
    [item.id, key, o.thread ?? key, o.folder ?? "inbox", o.from ?? "inconnu@example.test", subject, o.bulk ?? false, o.minutes ?? 10],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply, due_on) VALUES ($1, 'done', $2, $3, 'rules', $4, $5)`,
    [item.id, o.type ?? "info", o.urgency ?? 2, o.reply ?? false, o.due ?? null],
  );
  return { id: item.id, key };
}
async function person(name: string, email: string) {
  const p = (await runAction(db.pool, owner, "crm.person.create", {
    givenName: name,
    emails: [{ label: "perso", value: email }],
    inICloud: false,
  })) as { id: string };
  return p.id;
}
const suggestions = async () => (await importantSuggestions(db.pool, today)).map((s) => [s.subject, s.reasons, s.relation]);
const clear = () => db.pool.query(`UPDATE mail_messages SET handled_at = now()`);

beforeAll(async () => {
  db = await createTestDatabase("mails_important");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-i', 'gmail', 'I', false, '{}')`);
});
afterAll(async () => {
  await db?.drop();
});

it("le rôle dans LE projet du mail pèse ; une simple fiche, un autre projet ou une adresse partagée, non", async () => {
  const sam = await person("Sam", "sam@club.example.test");
  await person("Noa", "noa@example.test");
  const a = await person("Lou", "commune@example.test");
  await person("Max", "commune@example.test");
  await db.pool.query(`INSERT INTO crm_person_roles (person_item_id, type_id, context_id) VALUES ($1, 'comptable', 'tigerstorm')`, [sam]);
  await db.pool.query(`UPDATE crm_people SET favorite_at = now() WHERE item_id = $1`, [a]);
  await mail("Comptes du club", { from: "Sam@club.example.test", reply: true, context: "tigerstorm" });
  await mail("Autre sujet", { from: "sam@club.example.test", reply: true, context: "pret" });
  await mail("De Noa", { from: "noa@example.test", reply: true });
  await mail("Adresse commune", { from: "commune@example.test", reply: true });
  await mail("Promo", { from: "sam@club.example.test", reply: true, context: "tigerstorm", bulk: true });
  expect(await suggestions()).toEqual([["Comptes du club", ["reply", "person"], "Comptable · Tigerstorm"]]);
  // Le récapitulatif d'Aujourd'hui met ce mail devant les autres, avec son motif.
  const first = (await mailsNeedingAttention(db.pool, today))[0]!;
  expect([first.title, first.relation]).toEqual(["Comptes du club", "Comptable · Tigerstorm"]);
  // Une suggestion n'entre ni dans la vue, ni dans le compteur.
  expect((await listConversations(db.pool, { view: "important" })).total).toBe(0);
  expect((await conversationCounts(db.pool)).important).toBe(0);
  await clear();
});

it("valider pose l'étoile ; annuler la remet en suggestion ; retirer l'étoile évite de la reproposer", async () => {
  const m = await mail("Critique", { urgency: 4 });
  const { group } = await runAction(db.pool, owner, "mail.manage", { mailIds: [m.id], action: "star" });
  expect(await suggestions()).toEqual([]);
  expect((await conversationCounts(db.pool)).important).toBe(1);
  await undoGroup(db.pool, group, "owner");
  expect(await suggestions()).toEqual([["Critique", ["urgent"], null]]);
  await runAction(db.pool, owner, "mail.manage", { mailIds: [m.id], action: "star" });
  await runAction(db.pool, owner, "mail.manage", { mailIds: [m.id], action: "unstar" });
  expect(await suggestions()).toEqual([]);
  await clear();
});

it("ignorer vaut pour le fil ; un nouveau motif peut revenir ; le refus s'annule", async () => {
  const soon = addDays(today, 2);
  const m = await mail("Dossier", { due: soon, thread: "fil-d", minutes: 30 });
  await runAction(db.pool, owner, "mail.important.ignore", { mailId: m.id, ignored: true });
  expect(await suggestions()).toEqual([]);
  await mail("Re: Dossier", { due: soon, thread: "fil-d", minutes: 20 });
  expect(await suggestions()).toEqual([]);
  const next = await mail("Re: Dossier", { due: addDays(today, 1), thread: "fil-d", minutes: 10 });
  expect(await suggestions()).toEqual([["Re: Dossier", ["due"], null]]);
  await runAction(db.pool, owner, "mail.important.ignore", { mailId: next.id, ignored: true });
  expect(await suggestions()).toEqual([]);
  await runAction(db.pool, owner, "mail.important.ignore", { mailId: next.id, ignored: false });
  expect((await suggestions()).length).toBe(1);
  expect((await db.pool.query(`SELECT 1 FROM mail_important_dismissals WHERE thread_key = 'fil-d'`)).rowCount).toBe(0);
  await clear();
});

it("une étoile retirée dans Gmail vaut un refus ; une étoile encore en route tient", async () => {
  const m = await mail("Étoile du téléphone", { urgency: 4 });
  await db.pool.query(`UPDATE mail_messages SET is_starred = true WHERE item_id = $1`, [m.id]);
  await updateRemoteFlags(db.pool, "mail-i", m.key, { folder: "inbox", labels: ["INBOX"], isRead: false, isStarred: false });
  expect(await suggestions()).toEqual([]);
  expect((await db.pool.query(`SELECT 1 FROM mail_important_dismissals WHERE thread_key = $1`, [m.key])).rowCount).toBe(1);

  const other = await mail("Étoile en route", { urgency: 4 });
  await runAction(db.pool, owner, "mail.manage", { mailIds: [other.id], action: "star" });
  await updateRemoteFlags(db.pool, "mail-i", other.key, { folder: "inbox", labels: ["X"], isRead: false, isStarred: false });
  expect((await db.pool.query(`SELECT 1 FROM mail_important_dismissals WHERE thread_key = $1`, [other.key])).rowCount).toBe(0);
  await expect(
    runAction(db.pool, { kind: "agent", agentId: "assistant" }, "mail.important.ignore", { mailId: other.id, ignored: true }),
  ).rejects.toThrow();
});
