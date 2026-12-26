import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { syncCalendarList } from "@/domains/calendar/calendars";
import { createLocalEvent } from "@/domains/calendar/events";
import { createTrip, removeTrip } from "@/domains/travel/trips";
import { listWishes, wishesCalendar } from "@/domains/travel/wishes";
import { withTransaction } from "@/lib/db";
import { setModuleEnabled } from "@/lib/modules/settings";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Souhaits comparés à l'agenda, contre une vraie base : ce qui « prend » un jour (un autre voyage daté, un
 * événement de plus d'une journée) et ce qui n'en prend pas. Lieux et événements fictifs ; « aujourd'hui » est fixé.
 */
let db: TestDatabase;
const TODAY = "2026-12-26";
const owner = { kind: "owner" } as const;
let summer = "";
let noYear = "";
let calendarId = "";
const fit = async () => (await wishesCalendar(db.pool, await listWishes(db.pool, TODAY), TODAY)).byPlace;

beforeAll(async () => {
  db = await createTestDatabase("atlas_souhaits_agenda");
  summer = (await runAction(db.pool, owner, "travel.wish.create", { name: "Lagune Fictive", season: "summer", year: 2027, days: 10 }))
    .id as string;
  noYear = (await runAction(db.pool, owner, "travel.wish.create", { name: "Mesa Fictive", season: "summer", days: 5 })).id as string;
  await withTransaction(db.pool, async (client) => {
    await client.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('agenda-test', 'demo-calendar', 'Agenda', false)`);
    await syncCalendarList(
      client,
      "agenda-test",
      [{ url: "https://calendrier.example.test/perso/", displayName: "Perso", color: null, ctag: null }],
      { writable: true, actor: "system" },
    );
  });
  calendarId = (await db.pool.query<{ id: string }>(`SELECT id FROM calendars`)).rows[0]!.id;
});
afterAll(async () => {
  await db?.drop();
});

describe("souhaits comparés à l'agenda", () => {
  it("rien de pris : l'été entier est libre ; sans année visée, rien à comparer", async () => {
    const all = await fit();
    expect(all[summer]).toMatchObject({ state: "open", takenDays: 0, eventDays: 0, free: { days: 92 }, fits: true });
    expect(all[noYear]).toEqual({ state: "none" });
  });

  it("un autre voyage daté prend ses jours ; un voyage sans dates, un voyage retiré : non", async () => {
    await createTrip(db.pool, { title: "Tour fictif", startsOn: "2027-06-28", endsOn: "2027-07-04" }, "owner");
    await createTrip(db.pool, { title: "Idée fictive" }, "owner");
    const gone = await createTrip(db.pool, { title: "Annulé fictif", startsOn: "2027-08-01", endsOn: "2027-08-20" }, "owner");
    await removeTrip(db.pool, gone, "owner");
    expect((await fit())[summer]).toMatchObject({
      takenDays: 7,
      tripDays: 7,
      eventDays: 0,
      free: { from: "2027-07-05", to: "2027-08-31", days: 58 },
    });
  });

  it("un événement de plus d'une journée prend ses jours, à l'heure de Bruxelles ; son dernier jour compris", async () => {
    // Journée entière, du 10 au 12 août : trois jours.
    await createLocalEvent(
      db.pool,
      { calendarId, title: "Camp fictif", allDay: true, startDate: "2027-08-10", endDate: "2027-08-12" },
      "owner",
    );
    // Avec des heures, du vendredi soir au dimanche midi : trois jours touchés.
    await createLocalEvent(
      db.pool,
      { calendarId, title: "Week-end fictif", startDate: "2027-07-16", startTime: "18:00", endDate: "2027-07-18", endTime: "12:00" },
      "owner",
    );
    expect((await fit())[summer]).toMatchObject({
      takenDays: 13,
      tripDays: 7,
      eventDays: 6,
      // Le mois de juin avant le voyage : 27 jours, la plus longue suite (du 19 juillet au 9 août : 22).
      free: { from: "2027-06-01", to: "2027-06-27", days: 27 },
      fits: true,
    });
  });

  it("ne prennent aucun jour : une journée entière seule, un rendez-vous, une soirée qui passe minuit, un événement annulé", async () => {
    const before = (await fit())[summer];
    await createLocalEvent(db.pool, { calendarId, title: "Anniversaire fictif", allDay: true, startDate: "2027-07-25" }, "owner");
    await createLocalEvent(db.pool, { calendarId, title: "Rendez-vous fictif", startDate: "2027-07-26", startTime: "09:00" }, "owner");
    await createLocalEvent(
      db.pool,
      { calendarId, title: "Soirée fictive", startDate: "2027-07-27", startTime: "22:00", endDate: "2027-07-28", endTime: "02:00" },
      "owner",
    );
    const cancelled = await createLocalEvent(
      db.pool,
      { calendarId, title: "Stage fictif", allDay: true, startDate: "2027-07-29", endDate: "2027-08-05" },
      "owner",
    );
    await db.pool.query(`UPDATE calendar_events SET status = 'cancelled' WHERE item_id = $1`, [cancelled.id]);
    expect((await fit())[summer]).toEqual(before);
  });

  it("module Agenda éteint : l'agenda n'est pas lu, seuls les voyages comptent, et c'est dit", async () => {
    await setModuleEnabled(db.pool, "agenda", false, "owner");
    const result = await wishesCalendar(db.pool, await listWishes(db.pool, TODAY), TODAY);
    expect(result.agendaRead).toBe(false);
    expect(result.byPlace[summer]).toMatchObject({ takenDays: 7, tripDays: 7, eventDays: null, free: { from: "2027-07-05", days: 58 } });
    await setModuleEnabled(db.pool, "agenda", true, "owner");
    expect((await wishesCalendar(db.pool, await listWishes(db.pool, TODAY), TODAY)).agendaRead).toBe(true);
  });

  it("un souhait devenu un voyage n'est plus comparé ; son voyage daté prend des jours aux autres", async () => {
    const other = (await runAction(db.pool, owner, "travel.wish.create", { name: "Oasis Fictive", season: "summer", year: 2027, days: 4 }))
      .id as string;
    await runAction(db.pool, owner, "travel.wish.plan", { id: other, plan: { startsOn: "2027-08-20", endsOn: "2027-08-23" } });
    const all = await fit();
    expect(all[other]).toBeUndefined();
    expect(all[summer]).toMatchObject({ tripDays: 11, takenDays: 17 });
  });
});
