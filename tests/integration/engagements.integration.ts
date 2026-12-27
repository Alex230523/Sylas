import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { localDate, localTime, zonedTimeToInstant, addDays } from "@/lib/time";
import { applyRemoteObject, createLocalEvent, getCalendarEvent } from "@/domains/calendar/events";
import { buildEventObject } from "@/domains/calendar/ics";
import { withTransaction } from "@/lib/db";
import { listChanges } from "@/domains/engagements/changes";
import { listCommitments } from "@/domains/engagements/commitments";
import { threadDecisions } from "@/domains/engagements/decisions";
import { receiveThreads } from "@/domains/messages/bridge";
import { relayBatchInput } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 12C : promesses, changements de programme et décisions, contre une vraie base. Données fictives. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const owner = { kind: "owner" } as const;
const options = { keyring: () => keys };
const today = localDate();
const day = addDays(today, 10);
let calendarId = "";
let n = 0;

/** `ago` : minutes avant maintenant. */
type Line = { from?: string; text: string; ago: number };
async function say(chat: string, lines: Line[], type: "group" | "single" = "group") {
  await receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "f",
      backfill: false,
      chats: [{ id: chat, type, title: chat }],
      items: lines.map((l) => ({
        chat,
        id: `m${++n}`,
        outgoing: !l.from,
        sender: l.from ?? "Alex Fictif",
        timestamp: new Date(Date.now() - l.ago * 60_000).toISOString(),
        sortKey: String(1_000_000 + n),
        text: l.text,
        kind: "text",
        media: [],
      })),
    }),
    "owner",
  );
}
async function mail(key: string, body: string, ago: number, o: { sent?: boolean; name?: string; address?: string; bulk?: boolean } = {}) {
  const item = await createItem(db.pool, { kind: "mail", title: key, source: "f", externalId: key }, "connector:f");
  const other = { name: o.name ?? "Noa Essai", address: o.address ?? "noa@example.test" };
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, to_addresses, subject, body_text, received_at, sent_at, is_bulk)
     VALUES ($1, 'f', $2, $3, $4, $5, $6, $2, $7, $8, $8, $9)`,
    [
      item.id,
      key,
      o.sent ? "sent" : "inbox",
      o.sent ? "Alex" : other.name,
      o.sent ? "alex@example.test" : other.address,
      JSON.stringify([o.sent ? other : { name: "Alex", address: "alex@example.test" }]),
      body,
      new Date(Date.now() - ago * 60_000),
      o.bulk ?? false,
    ],
  );
  return item.id;
}
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = owner) =>
  runAction(db.pool, actor, name, input as never, {}, options) as Promise<never>;
const board = () => listCommitments(db.pool, keys);
const sourceOf = (c: { sources: { ref: { type: string; id: string }; sentence: string }[] }) => ({
  type: c.sources[0]!.ref.type,
  id: c.sources[0]!.ref.id,
  sentence: c.sources[0]!.sentence,
});
const event = (title: string, time: string, o: { date?: string; location?: string } = {}) =>
  createLocalEvent(
    db.pool,
    { calendarId, title, startDate: o.date ?? day, startTime: time, durationMinutes: 90, location: o.location ?? null },
    "owner",
  );
const when = async (id: string) => {
  const e = await getCalendarEvent(db.pool, id);
  return e && [localDate(e.start), localTime(e.start), localTime(e.end), e.location];
};
const count = async (sql: string) => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("engagements");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('f', 'gmail', 'F', false, '{}'), ('cal', 'icloud', 'C', true, '{}')`,
  );
  calendarId = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name, writable, sync_enabled) VALUES ('cal', 'https://cal.example.test/f/', 'Fictif', true, true) RETURNING id`,
    )
  ).rows[0]!.id;
});
beforeEach(async () => {
  await db.pool.query(
    `DELETE FROM commitments; DELETE FROM message_threads; DELETE FROM mail_messages; DELETE FROM calendar_outbox; DELETE FROM calendar_events`,
  );
});
afterAll(async () => {
  await db?.drop();
});

it("une promesse dite par message puis par mail n'en fait qu'une, et une seule tâche", async () => {
  await say("Noa Essai", [{ text: "Je t'envoie le budget du tournoi vendredi prochain", ago: 600 }], "single");
  await mail("budget", "Bonjour Noa,\nJ'enverrai le budget du tournoi demain.\nAlex", 300, { sent: true });
  await mail("pub", "Je t'envoie notre catalogue du tournoi demain.", 200, { bulk: true, name: "Pub", address: "pub@example.test" });
  const { mine, theirs } = await board();
  expect(mine).toHaveLength(1);
  expect(theirs).toHaveLength(0);
  expect(mine[0]!).toMatchObject({ id: null, who: "Noa Essai", dueOn: addDays(localDate(new Date(Date.now() - 300 * 60_000)), 1) });
  expect(mine[0]!.sources.map((s) => s.place)).toEqual(["WhatsApp", "Mails"]);
  // Rien n'est écrit tant qu'Alex n'a pas répondu.
  expect([await count("commitments"), await count("tasks")]).toEqual([0, 0]);

  const input = { source: sourceOf(mine[0]!), status: "open", text: "Envoyer le budget" };
  const [a, b] = (await Promise.all([act("engagements.commitment", input), act("engagements.commitment", input)])) as { id: string }[];
  expect(a!.id).toBe(b!.id);
  expect([await count("commitments"), await count("commitment_sources")]).toEqual([1, 2]);
  const t1 = (await act("engagements.commitment.task", { id: a!.id })) as { taskId: string; created: boolean };
  const t2 = (await act("engagements.commitment.task", { id: a!.id })) as { taskId: string; created: boolean };
  expect([t1.created, t2.created, t1.taskId === t2.taskId]).toEqual([true, false, true]);
  // Redite ailleurs ensuite : elle rejoint la même, sans nouvelle proposition.
  await say("Noa Essai", [{ text: "Je te transmets le budget lundi, promis", ago: 5 }], "single");
  const after = await board();
  expect(after.mine).toHaveLength(1);
  expect(after.mine[0]!).toMatchObject({ id: a!.id, text: "Envoyer le budget", task: { id: t1.taskId, done: false } });
  expect(after.mine[0]!.sources).toHaveLength(3);
  // Rien du contenu dans les événements ni en clair dans la table.
  const traces = await db.pool.query(
    `SELECT payload::text AS t FROM events WHERE type = 'engagements.changed' UNION ALL SELECT content_encrypted FROM commitments`,
  );
  // Le hasard d'un texte chiffré peut contenir « noa » : on n'y cherche que des mots entiers.
  expect(JSON.stringify(traces.rows)).not.toMatch(/budget|\bNoa\b/);
});

it("la preuve est montrée, jamais appliquée ; une réponse vague reste à vérifier", async () => {
  await say(
    "Noa Essai",
    [
      { text: "Je t'envoie la convention demain", ago: 900 },
      { text: "Voilà la convention signée", ago: 100 },
    ],
    "single",
  );
  await say(
    "Lou Fictive",
    [
      { from: "Lou Fictive", text: "Je te rapporte les maillots samedi", ago: 900 },
      { from: "Lou Fictive", text: "C'est fait", ago: 50 },
    ],
    "single",
  );
  const { mine, theirs } = await board();
  expect(mine[0]!).toMatchObject({ status: "open", proof: { sure: true, excerpt: "Voilà la convention signée" } });
  expect(theirs[0]!).toMatchObject({ who: "Lou Fictive", owner: "autre", proof: { sure: false } });
  await act("engagements.commitment", { source: sourceOf(mine[0]!), status: "done", proof: mine[0]!.proof!.ref });
  const done = await board();
  expect(done.mine).toHaveLength(0);
  expect(done.done[0]!.proof?.href).toMatch(/^\/messages\?fil=/);
  // Ignorée : plus proposée, et rien de son texte n'est gardé.
  await act("engagements.commitment", { source: sourceOf(theirs[0]!), status: "ignored" });
  expect((await board()).theirs).toHaveLength(0);
  expect(await count("commitments WHERE status = 'ignored' AND content_encrypted IS NOT NULL")).toBe(0);
});

it("un fil privé ou exclu se tait, même pour une promesse déjà confirmée ; une IA ne répond pas", async () => {
  await say("Noa Essai", [{ text: "Je t'envoie la convention demain", ago: 60 }], "single");
  const [c] = (await board()).mine;
  await expect(
    act("engagements.commitment", { source: sourceOf(c!), status: "open" }, { kind: "agent", agentId: "assistant" }),
  ).rejects.toThrow();
  await act("engagements.commitment", { source: sourceOf(c!), status: "open" });
  await db.pool.query("UPDATE message_threads SET private_mode = true");
  expect(await board()).toMatchObject({ mine: [], theirs: [], done: [] });
  await db.pool.query("UPDATE message_threads SET private_mode = false, excluded_at = now()");
  expect((await board()).mine).toEqual([]);
});

it("un changement de salle proposé puis retiré ne laisse rien ; un horaire corrigé deux fois donne le dernier", async () => {
  const meeting = await event("Réunion tournoi", "10:00", { location: "Salle Alpha" });
  await say("Tournoi fictif", [
    { from: "Noa", text: "Pour la réunion, on pourrait changer pour la salle Omega ?", ago: 300 },
    { from: "Lou", text: "Finalement on garde la salle Alpha", ago: 200 },
  ]);
  expect(await listChanges(db.pool, keys)).toEqual([]);
  await say("Tournoi fictif", [
    { from: "Noa", text: "La réunion est décalée à 11h", ago: 90 },
    { from: "Lou", text: "Non, 11h30 plutôt", ago: 80 },
  ]);
  const [change, ...rest] = await listChanges(db.pool, keys);
  expect(rest).toEqual([]);
  expect(change!).toMatchObject({
    time: "11:30",
    place: null,
    cancelled: false,
    events: [{ id: meeting.id, time: "10:00", location: "Salle Alpha" }],
  });
  expect(change!.steps).toHaveLength(4);
  expect(await when(meeting.id)).toEqual([day, "10:00", "11:30", "Salle Alpha"]);

  const e = change!.events[0]!;
  const apply = { answer: "applied", entryId: change!.entryId, eventId: e.id, occurrence: e.occurrence, version: e.version, time: "11:30" };
  await expect(act("engagements.change", { ...apply, version: "ancienne" })).rejects.toMatchObject({ code: "CONFLICT" });
  await act("engagements.change", apply);
  expect(await when(meeting.id)).toEqual([day, "11:30", "13:00", "Salle Alpha"]);
  expect(await listChanges(db.pool, keys)).toEqual([]);
  // Un double clic : la version a changé, rien ne bouge deux fois.
  await expect(act("engagements.change", apply)).rejects.toMatchObject({ code: "CONFLICT" });
  // Un nouveau message rouvre la question.
  await say("Tournoi fictif", [{ from: "Noa", text: "La réunion est annulée", ago: 1 }]);
  const [again] = await listChanges(db.pool, keys);
  expect(again!).toMatchObject({ cancelled: true, steps: [{ text: "La réunion est annulée" }] });
  await act("engagements.change", { answer: "ignored", entryId: again!.entryId, eventId: e.id });
  expect(await listChanges(db.pool, keys)).toEqual([]);
  expect(await when(meeting.id)).toEqual([day, "11:30", "13:00", "Salle Alpha"]);
});

it("plusieurs événements possibles : tous sont proposés ; un rendez-vous sans rapport ne l'est pas", async () => {
  const a = await event("Entraînement équipe A", "10:00");
  const b = await event("Entraînement équipe B", "14:00");
  await event("Dentiste", "09:00", { date: addDays(day, 1) });
  await say("Club fictif", [{ from: "Noa", text: "L'entraînement est annulé", ago: 30 }]);
  const [change] = await listChanges(db.pool, keys);
  expect(change!.events.map((e) => e.id).sort()).toEqual([a.id, b.id].sort());
  const chosen = change!.events.find((e) => e.id === b.id)!;
  await act("engagements.change", {
    answer: "applied",
    entryId: change!.entryId,
    eventId: b.id,
    occurrence: chosen.occurrence,
    version: chosen.version,
    cancel: true,
  });
  expect(await when(b.id)).toBeUndefined();
  expect(await when(a.id)).toEqual([day, "10:00", "11:30", null]);
  await say("Autre fictif", [{ from: "Lou", text: "On pourrait se voir à 18h ?", ago: 5 }]);
  expect((await listChanges(db.pool, keys)).filter((c) => c.threadTitle === "Autre fictif")).toEqual([]);
});

it("invités et séries : rien sans avoir vu la conséquence, une seule date annulée", async () => {
  const start = zonedTimeToInstant(day, "10:00");
  const ics = buildEventObject("serie-12c", {
    summary: "Comité hebdomadaire",
    description: null,
    location: "Salle Alpha",
    start,
    end: new Date(start.getTime() + 3_600_000),
    allDay: false,
  }).replace("END:VEVENT", "RRULE:FREQ=WEEKLY;COUNT=3\r\nATTENDEE:mailto:noa@example.test\r\nEND:VEVENT");
  await withTransaction(db.pool, (client) =>
    applyRemoteObject(
      client,
      { id: calendarId, connectorId: "cal", contextId: null },
      { href: "/f/serie.ics", etag: "1", ics },
      "connector:cal",
    ),
  );
  await say("Comité fictif", [{ from: "Noa", text: "Le comité hebdomadaire est déplacé dans la salle Omega", ago: 30 }]);
  const [change] = await listChanges(db.pool, keys);
  const e = change!.events[0]!;
  expect(e).toMatchObject({ recurring: true, invited: 1 });
  const base = { answer: "applied", entryId: change!.entryId, eventId: e.id, occurrence: e.occurrence, version: e.version };
  await expect(act("engagements.change", { ...base, location: "Salle Omega" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(act("engagements.change", { ...base, location: "Salle Omega", guestsSeen: true })).rejects.toThrow(/toutes ses dates/);
  await act("engagements.change", { ...base, cancel: true, guestsSeen: true });
  expect(await count(`calendar_occurrences WHERE event_item_id = '${e.id}'`)).toBe(2);
});

it("décisions : l'historique, la correction d'Alex, et rien pour un fil privé", async () => {
  await say("Voyage fictif", [
    { from: "Noa", text: "Je propose le minibus pour le tournoi", ago: 50 },
    { from: "Lou", text: "👍", ago: 45 },
    { from: "Lou", text: "C'est décidé, on prend le minibus", ago: 40 },
  ]);
  const thread = (await db.pool.query<{ id: string }>("SELECT id FROM message_threads")).rows[0]!.id;
  const read = async () => (await threadDecisions(db.pool, keys, thread)).decisions;
  const before = await read();
  expect(before.map((d) => [d.author, d.state])).toEqual([
    ["Lou", "confirmee"],
    ["Noa", "remplacee"],
  ]);
  await act("engagements.decision", { entryId: before[0]!.entryId, state: "proposition" });
  expect((await read())[0]!).toMatchObject({ state: "proposition", corrected: true });
  await act("engagements.decision", { entryId: before[0]!.entryId, state: "aucune" });
  expect((await read()).map((d) => d.state)).toEqual(["proposition"]);
  await act("engagements.decision", { entryId: before[0]!.entryId, state: null });
  expect(await read()).toHaveLength(2);
  await db.pool.query("UPDATE message_threads SET private_mode = true");
  expect(await threadDecisions(db.pool, keys, thread)).toMatchObject({ hidden: true, decisions: [] });
  await expect(act("engagements.decision", { entryId: before[0]!.entryId, state: "annulee" })).rejects.toMatchObject({ code: "NOT_FOUND" });
});
