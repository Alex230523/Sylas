import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPerson } from "@/domains/crm/people";
import {
  confirmParticipants,
  lastConfirmedEncounter,
  occurrenceParticipants,
  participationOccurrence,
  setParticipation,
  startedOccurrences,
} from "@/domains/calendar/participants";
import { createItem } from "@/lib/items/items";
import { linkItems } from "@/lib/items/links";
import { runAction } from "@/actions/run";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Participants d'une occurrence (Communication V7, étape 06, C8), contre une vraie base et des invités fictifs :
 * les invités du calendrier et les personnes reliées sont proposés sans rien écrire, une invitation acceptée
 * n'est qu'un indice à confirmer, le relevé en lot laisse les exceptions, un grand événement ou un appel vidéo
 * ne fait pas de rencontre, un événement annulé refuse une présence, et rien ne part vers le calendrier.
 */
let db: TestDatabase;
let calendar = "";
const agent = { kind: "agent", agentId: "assistant" } as const;
const person = async (givenName: string, email?: string) =>
  (
    await createPerson(
      db.pool,
      { givenName, familyName: "Fictive", inICloud: false, ...(email ? { emails: [{ label: "perso", value: email }] } : {}) },
      "owner",
    )
  ).id;

const ics = (attendees: string[], extra = "") =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SYLAS//test//FR",
    "BEGIN:VEVENT",
    `UID:uid-${Math.random().toString(36).slice(2)}`,
    "DTSTAMP:20260101T000000Z",
    "DTSTART:20260110T090000Z",
    "DTEND:20260110T100000Z",
    "SUMMARY:Réunion fictive",
    "ORGANIZER:mailto:orga@example.test",
    ...attendees,
    extra,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");

async function event(options: { attendees?: string[]; start: Date; location?: string; status?: string; recurringAlso?: Date[] }) {
  const item = await createItem(db.pool, { kind: "event", title: "Réunion fictive" }, "owner");
  await db.pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, location, recurring, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      item.id,
      calendar,
      `/fictif/${item.id}.ics`,
      `uid-${item.id}`,
      ics(options.attendees ?? []),
      options.start,
      new Date(options.start.getTime() + 3_600_000),
      options.location ?? null,
      Boolean(options.recurringAlso?.length),
      options.status ?? "confirmed",
    ],
  );
  for (const other of options.recurringAlso ?? [])
    await db.pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
      item.id,
      other,
      new Date(other.getTime() + 3_600_000),
    ]);
  return item.id;
}
const outboxes = async () =>
  (await db.pool.query<{ n: string }>("SELECT (SELECT count(*) FROM calendar_outbox) + (SELECT count(*) FROM crm_contact_outbox) AS n"))
    .rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("agenda_participants");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-fictif', 'icloud-caldav', 'Agenda fictif', true, '{}') ON CONFLICT DO NOTHING`,
  );
  calendar = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-fictif', 'https://cal.example.test/fictif/', 'Fictif') RETURNING id`,
    )
  ).rows[0]!.id;
});
afterAll(async () => {
  await db?.drop();
});

describe("Participants d'une occurrence (C8)", () => {
  it("les invités du carnet et les personnes reliées sont proposés avec leur réponse, sans rien écrire ; hors carnet, rien n'est créé", async () => {
    const ana = await person("Ana", "ana@example.test");
    const ben = await person("Ben", "ben@example.test");
    const cleo = await person("Cléo");
    const id = await event({
      start: new Date("2026-01-10T09:00:00Z"),
      attendees: [
        "ATTENDEE;PARTSTAT=ACCEPTED:mailto:ana@example.test",
        "ATTENDEE;PARTSTAT=DECLINED:mailto:ben@example.test",
        "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:inconnu@example.test",
      ],
    });
    await linkItems(db.pool, { fromItemId: id, toItemId: cleo }, "owner");
    const occurrence = (await participationOccurrence(db.pool, id, null, new Date("2026-02-01")))!;
    const view = (await occurrenceParticipants(db.pool, id, occurrence, new Date("2026-02-01")))!;
    expect(view.rows.map((r) => [r.label, r.invitation, r.presence, r.origin, r.probable])).toEqual([
      ["Ana Fictive", "accepted", "unknown", "calendar", true],
      ["Cléo Fictive", "none", "unknown", "linked", true],
      ["Ben Fictive", "declined", "unknown", "calendar", false],
    ]);
    expect(view.outside.sort()).toEqual(["inconnu@example.test", "orga@example.test"]);
    expect((await db.pool.query("SELECT 1 FROM calendar_participants WHERE event_item_id = $1", [id])).rowCount).toBe(0);
    // Avant la fin de l'occurrence, rien n'est « à confirmer ».
    const before = (await occurrenceParticipants(db.pool, id, occurrence, new Date("2026-01-10T09:30:00Z")))!;
    expect(before.rows.some((r) => r.probable)).toBe(false);
    expect(ana && ben).toBeTruthy();
  });

  it("le relevé en lot laisse les exceptions, ne touche pas aux invitations et ne part pas vers le calendrier", async () => {
    const dia = await person("Dia", "dia@example.test");
    const eli = await person("Eli", "eli@example.test");
    const id = await event({
      start: new Date("2026-01-12T09:00:00Z"),
      location: "Salle fictive",
      attendees: ["ATTENDEE;PARTSTAT=ACCEPTED:mailto:dia@example.test", "ATTENDEE;PARTSTAT=ACCEPTED:mailto:eli@example.test"],
    });
    const start = "2026-01-12T09:00:00.000Z";
    const before = await outboxes();
    await confirmParticipants(db.pool, { eventId: id, occurrenceStart: start, personIds: [dia], presence: "onsite", met: true }, "owner");
    const view = (await occurrenceParticipants(db.pool, id, { start: new Date(start), end: new Date("2026-01-12T10:00:00Z") }))!;
    expect(view.rows.find((r) => r.personId === dia)).toMatchObject({ presence: "onsite", met: "met", stored: true });
    // Eli, décochée : toujours à confirmer, rien d'écrit.
    expect(view.rows.find((r) => r.personId === eli)).toMatchObject({ presence: "unknown", stored: false, probable: true });
    // Consignée sans réponse : on affiche celle du calendrier, sans l'avoir écrite.
    expect(view.rows.find((r) => r.personId === dia)!.invitation).toBe("accepted");
    expect((await db.pool.query("SELECT invitation FROM calendar_participants WHERE person_item_id = $1", [dia])).rows[0].invitation).toBe(
      "none",
    );
    expect(await lastConfirmedEncounter(db.pool, dia, new Date("2027-01-01"))).toMatchObject({ eventId: id, location: "Salle fictive" });
    expect(await lastConfirmedEncounter(db.pool, eli, new Date("2027-01-01"))).toBeNull();
    expect(await outboxes()).toBe(before);
    await expect(
      runAction(db.pool, agent, "agenda.participation.confirm", {
        eventId: id,
        occurrenceStart: start,
        personIds: [eli],
        presence: "onsite",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      confirmParticipants(db.pool, { eventId: id, occurrenceStart: start, personIds: [eli], presence: "remote", met: true }, "owner"),
    ).rejects.toThrow(/sur place/);
  });

  it("grand événement : la coprésence ne vaut pas rencontre en lot ; appel vidéo signalé", async () => {
    const guests = await Promise.all(Array.from({ length: 13 }, (_, n) => person(`Invité${n}`, `invite${n}@example.test`)));
    const id = await event({
      start: new Date("2026-01-14T18:00:00Z"),
      attendees: guests.map((_, n) => `ATTENDEE;PARTSTAT=ACCEPTED:mailto:invite${n}@example.test`),
    });
    const start = "2026-01-14T18:00:00.000Z";
    const view = (await occurrenceParticipants(db.pool, id, { start: new Date(start), end: new Date("2026-01-14T19:00:00Z") }))!;
    expect(view.large).toBe(true);
    await expect(
      confirmParticipants(db.pool, { eventId: id, occurrenceStart: start, personIds: guests, presence: "onsite", met: true }, "owner"),
    ).rejects.toThrow(/Grand événement/);
    expect(
      await confirmParticipants(db.pool, { eventId: id, occurrenceStart: start, personIds: guests, presence: "onsite" }, "owner"),
    ).toEqual({
      confirmed: 13,
    });
    // Une rencontre reste possible personne par personne.
    await setParticipation(db.pool, { eventId: id, occurrenceStart: start, personId: guests[0], met: "met" }, "owner");
    expect(await lastConfirmedEncounter(db.pool, guests[0]!, new Date("2027-01-01"))).toMatchObject({ eventId: id });
    expect(await lastConfirmedEncounter(db.pool, guests[1]!, new Date("2027-01-01"))).toBeNull();

    const call = await event({ start: new Date("2026-01-15T09:00:00Z"), location: "https://meet.google.com/abc-defg-hij" });
    const callView = (await occurrenceParticipants(db.pool, call, {
      start: new Date("2026-01-15T09:00:00Z"),
      end: new Date("2026-01-15T10:00:00Z"),
    }))!;
    expect(callView.video).toBe(true);
  });

  it("une série : la dernière occurrence commencée par défaut, chacune la sienne ; un événement annulé refuse une présence", async () => {
    const fae = await person("Fae", "fae@example.test");
    const first = new Date("2026-01-05T08:00:00Z");
    const later = [new Date("2026-01-12T08:00:00Z"), new Date("2026-01-19T08:00:00Z")];
    const id = await event({ start: first, recurringAlso: later, attendees: ["ATTENDEE;PARTSTAT=ACCEPTED:mailto:fae@example.test"] });
    const now = new Date("2026-01-15T00:00:00Z");
    expect((await participationOccurrence(db.pool, id, null, now))!.start).toEqual(later[0]);
    expect((await participationOccurrence(db.pool, id, first, now))!.start).toEqual(first);
    expect(await startedOccurrences(db.pool, id, 6, now)).toEqual([later[0]]);
    await setParticipation(db.pool, { eventId: id, occurrenceStart: later[0]!.toISOString(), personId: fae, presence: "onsite" }, "owner");
    const firstView = (await occurrenceParticipants(db.pool, id, { start: first, end: new Date("2026-01-05T09:00:00Z") }, now))!;
    expect(firstView.rows.find((r) => r.personId === fae)).toMatchObject({ presence: "unknown", stored: false });

    const cancelled = await event({ start: new Date("2026-01-20T08:00:00Z"), status: "cancelled" });
    const iso = "2026-01-20T08:00:00.000Z";
    await expect(
      setParticipation(db.pool, { eventId: cancelled, occurrenceStart: iso, personId: fae, presence: "onsite" }, "owner"),
    ).rejects.toThrow(/annulé/);
    await setParticipation(db.pool, { eventId: cancelled, occurrenceStart: iso, personId: fae, presence: "absent" }, "owner");
    const view = (await occurrenceParticipants(db.pool, cancelled, { start: new Date(iso), end: new Date("2026-01-20T09:00:00Z") }, now))!;
    expect(view).toMatchObject({ cancelled: true });
    expect(view.rows.every((r) => !r.probable)).toBe(true);
  });
});
