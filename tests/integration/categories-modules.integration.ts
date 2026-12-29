import { assignTaskToFlow, createFlowBlock, listFlowTasks } from "@/domains/calendar/flow";
import { doneTaskSlots, listPlacedTasks } from "@/domains/calendar/placed";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { classifyPersonalEvents } from "@/automations/event-contexts";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { listEvents } from "@/lib/events/events";
import { listLinks } from "@/lib/items/links";
import { addDays, localDate, weekdayOf } from "@/lib/time";
import { connectICloud } from "@/connectors/calendar-accounts";
import { listCalendars, updateCalendar } from "@/domains/calendar/calendars";
import { eventContextSuggestions, eventPeople, linkedHabits, personEvents } from "@/domains/calendar/event-links";
import { getCalendarEvent } from "@/domains/calendar/events";
import { pullCalendars } from "@/domains/calendar/sync";
import { autoCheckHabits, habitBoard, listHabits } from "@/domains/journal/habits";
import { tripsCovering } from "@/domains/travel/trips";
import { loadProjectCards } from "@/server/project-cards";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeCalendarServer, sampleEvent } from "../support/fake-calendar";

/**
 * Plan unique, étape 03 : les cinq catégories reliées à leurs modules et au
 * calendrier, contre un faux serveur CalDAV et une vraie base.
 *
 * Priorité d'une casquette : le choix d'Alex, puis le calendrier, puis le
 * cercle des invités ; une synchronisation répétée ne défait rien ; un
 * calendrier en lecture seule reçoit casquette et habitude sans rien envoyer ;
 * aucune carte projet n'apparaît.
 */
let db: TestDatabase;
let server: FakeCalendarServer;
let home: string;
let readOnly: string;
const owner = { kind: "owner" } as const;
const actor = "connector:icloud" as const;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const day = addDays(today, 2);
const ics = (d: string, time: string) => `${d.replaceAll("-", "")}T${time.replace(":", "")}00`;

async function pull() {
  return withTransaction(db.pool, (client) => pullCalendars(client, "icloud", server, { actor }));
}
async function eventByTitle(title: string): Promise<string> {
  return (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'event' AND title = $1`, [title])).rows[0]!.id;
}
async function contextOf(id: string): Promise<string | null> {
  return (await db.pool.query<{ context_id: string | null }>(`SELECT context_id FROM items WHERE id = $1`, [id])).rows[0]!.context_id;
}
const outboxCount = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM calendar_outbox`)).rows[0]!.n;

const attendees = (...emails: string[]) => emails.map((e) => `ATTENDEE:mailto:${e}`);
function event(uid: string, summary: string, extra: string[] = [], rrule?: string) {
  // Les invités vont dans le VEVENT : on les glisse avant sa fin.
  return sampleEvent({ uid, summary, start: ics(day, "19:00"), end: ics(day, "21:00"), rrule }).replace(
    "BEGIN:VALARM",
    [...extra, "BEGIN:VALARM"].join("\r\n"),
  );
}

beforeAll(async () => {
  db = await createTestDatabase("categories_modules");
  server = new FakeCalendarServer();
  home = server.addCalendar("home", "Calendrier");
  server.addCalendar("teuf", "Teuf");
  server.addCalendar("menage", "Ménage");
  readOnly = server.addCalendar("fetes", "Fêtes du club", { readOnly: true });
  await connectICloud(
    db.pool,
    keyring,
    { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
    "owner",
    {},
    async () => server,
  );
  for (const [givenName, tag, email] of [
    ["Lucie", "famille", "lucie@example.test"],
    ["Tom", "ami", "tom@example.test"],
  ] as const) {
    await runAction(db.pool, owner, "crm.person.create", {
      givenName,
      familyName: "Exemple",
      tags: [tag],
      emails: [{ label: "perso", value: email }],
      inICloud: false,
    });
  }
});
afterAll(async () => {
  await db?.drop();
});

describe("catégories du calendrier reliées à leurs modules", () => {
  it("un calendrier nouvellement synchronisé prend la casquette de son nom ; un choix d'Alex sur un calendrier reste", async () => {
    await pull();
    const byName = async () => Object.fromEntries((await listCalendars(db.pool)).map((c) => [c.displayName, c.contextId]));
    expect(await byName()).toMatchObject({ Calendrier: null, Teuf: "amis", Ménage: "foyer", "Fêtes du club": null });
    // Alex range « Teuf » dans Famille ; un nouveau calendrier « Potes » apparaît sur l'iPhone.
    const teuf = (await listCalendars(db.pool)).find((c) => c.displayName === "Teuf")!;
    await updateCalendar(db.pool, teuf.id, { contextId: "famille" }, "owner");
    server.addCalendar("potes", "Potes");
    await pull();
    await pull();
    expect(await byName()).toMatchObject({ Teuf: "famille", Potes: "amis", Ménage: "foyer" });
    await updateCalendar(db.pool, teuf.id, { contextId: "amis" }, "owner");
  });

  it("priorité : choix d'Alex, puis calendrier, puis cercle — et une synchronisation répétée ne défait rien", async () => {
    const calendar = (await listCalendars(db.pool)).find((c) => c.displayName === "Calendrier")!;
    await updateCalendar(db.pool, calendar.id, { contextId: "perso" }, "owner");
    server.putDirectly(home, "diner.ics", event("diner@example.test", "Dîner", attendees("lucie@example.test")));
    server.putDirectly(home, "brunch.ics", event("brunch@example.test", "Brunch", attendees("lucie@example.test", "tom@example.test")));
    server.putDirectly(`${server.baseUrl}teuf/`, "soiree.ics", event("soiree@example.test", "Soirée", attendees("lucie@example.test")));
    await pull();
    const diner = await eventByTitle("Dîner");
    const brunch = await eventByTitle("Brunch");
    const soiree = await eventByTitle("Soirée");
    expect([await contextOf(diner), await contextOf(brunch), await contextOf(soiree)]).toEqual(["perso", "perso", "amis"]);

    // Cercle : Lucie (famille) seule → Famille ; Lucie et Tom → rien de sûr, une suggestion par cercle avec son motif.
    await classifyPersonalEvents(db.pool);
    expect(await contextOf(diner)).toBe("famille");
    expect(await contextOf(brunch)).toBe("perso");
    expect(await eventContextSuggestions(db.pool, brunch)).toEqual([
      { contextId: "famille", reason: "Lucie Exemple (famille) est invité·e" },
      { contextId: "amis", reason: "Tom Exemple (ami) est invité·e" },
    ]);
    // Le calendrier « Teuf » prime sur le cercle de Lucie.
    expect(await contextOf(soiree)).toBe("amis");

    // Alex tranche : le brunch va dans Amis. Plus de suggestion, et la règle des cercles n'y revient pas.
    await runAction(db.pool, owner, "calendar.event.set_context", { id: brunch, contextId: "amis" });
    expect(await eventContextSuggestions(db.pool, brunch)).toEqual([]);

    // Les deux rendez-vous changent sur l'iPhone ; la synchronisation, répétée, garde les casquettes.
    server.putDirectly(home, "diner.ics", event("diner@example.test", "Dîner (déplacé)", attendees("lucie@example.test")));
    server.putDirectly(
      home,
      "brunch.ics",
      event("brunch@example.test", "Brunch au parc", attendees("lucie@example.test", "tom@example.test")),
    );
    await pull();
    await pull();
    await classifyPersonalEvents(db.pool);
    expect(await contextOf(diner)).toBe("famille");
    expect(await contextOf(brunch)).toBe("amis");

    // Le calendrier change de casquette : ses rendez-vous suivent, sauf celui qu'Alex a rangé à la main.
    await updateCalendar(db.pool, calendar.id, { contextId: "couple" }, "owner");
    expect(await contextOf(diner)).toBe("couple");
    expect(await contextOf(brunch)).toBe("amis");
    await updateCalendar(db.pool, calendar.id, { contextId: "perso" }, "owner");
  });

  it("calendrier en lecture seule : casquette et habitude se posent dans SYLAS, rien ne part vers Apple", async () => {
    server.putDirectly(readOnly, "tournoi.ics", event("tournoi@example.test", "Tournoi (lecture seule)"));
    await pull();
    const tournoi = await eventByTitle("Tournoi (lecture seule)");
    const habit = await runAction(db.pool, owner, "journal.habit.create", { name: "Salle 1 h", frequency: "daily" });
    const before = await outboxCount();
    const writes = server.calls.filter((c) => /^(create|update|delete)/.test(c)).length;
    await runAction(db.pool, owner, "calendar.event.set_context", { id: tournoi, contextId: "amis" });
    await runAction(db.pool, owner, "calendar.event.link_habit", { id: tournoi, habitId: habit.id });
    expect(await outboxCount()).toBe(before);
    expect(server.calls.filter((c) => /^(create|update|delete)/.test(c)).length).toBe(writes);
    expect(await contextOf(tournoi)).toBe("amis");
    await expect(runAction(db.pool, owner, "calendar.event.set_context", { id: tournoi, contextId: "inconnue" })).rejects.toThrow(
      /casquette introuvable/,
    );
  });

  it("habitude reliée : une série la garde à chaque synchronisation, une coche par jour, des jours prévus à part de la fréquence", async () => {
    const salle = (await listHabits(db.pool)).find((h) => h.name === "Salle 1 h")!;
    // Jours prévus : lundi, mercredi, vendredi ; la fréquence reste « tous les jours ».
    await runAction(db.pool, owner, "journal.habit.update", {
      id: salle.id,
      habit: { name: "Salle 1 h", frequency: "daily", plannedWeekdays: [5, 1, 3] },
    });
    await runAction(db.pool, owner, "journal.habit.update", { id: salle.id, habit: { name: "Salle 1 h (Basic-Fit)", frequency: "daily" } });
    const updated = (await listHabits(db.pool)).find((h) => h.id === salle.id)!;
    expect(updated).toMatchObject({ frequency: "daily", plannedWeekdays: [1, 3, 5] });
    const board = (await habitBoard(db.pool, today)).find((h) => h.habit.id === salle.id)!;
    expect(board.planned).toBe([1, 3, 5].includes(weekdayOf(today) + 1));
    expect(board.scheduled).toBe(true);

    server.putDirectly(home, "gym.ics", event("gym@example.test", "Basic-Fit", [], "FREQ=WEEKLY;COUNT=10"));
    await pull();
    const gym = await eventByTitle("Basic-Fit");
    await runAction(db.pool, owner, "calendar.event.link_habit", { id: gym, habitId: salle.id });
    server.putDirectly(home, "gym.ics", event("gym@example.test", "Basic-Fit (jambes)", [], "FREQ=WEEKLY;COUNT=10"));
    await pull();
    await pull();
    expect((await linkedHabits(db.pool, [gym])).get(gym)).toBe(salle.id);

    // Cochée à la main, puis par Apple Santé (séance) : une seule coche, et la main d'Alex prime.
    await runAction(db.pool, owner, "journal.habit.check", { id: salle.id, check: { day: today, done: true } });
    await runAction(db.pool, owner, "journal.habit.check", { id: salle.id, check: { day: today, done: true } });
    await autoCheckHabits(
      db.pool,
      today,
      { workouts: [{ sport: "strength", minutes: 60 }], sleepHours: null, steps: null, mindfulMinutes: null },
      "owner",
    );
    const checks = await db.pool.query(`SELECT source FROM habit_checks WHERE habit_id = $1 AND day = $2`, [salle.id, today]);
    expect(checks.rows).toEqual([{ source: "alex" }]);

    await runAction(db.pool, owner, "calendar.event.link_habit", { id: gym, habitId: null });
    expect((await linkedHabits(db.pool, [gym])).has(gym)).toBe(false);
    const linked = (await listEvents(db.pool, { limit: 200 })).filter((e) => e.type === "calendar.event_habit_linked");
    expect(linked.map((e) => e.payload)).toEqual(expect.arrayContaining([{ linked: true }, { linked: false }]));
  });

  it("fiche contact : ses rendez-vous, et un nouveau rendez-vous relié à elle seule, sans invitation", async () => {
    const lucie = (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'person' AND title = 'Lucie Exemple'`)).rows[0]!
      .id;
    const created = await runAction(db.pool, owner, "calendar.event.create", {
      title: "Avec Lucie",
      startDate: addDays(today, 3),
      startTime: "12:00",
      durationMinutes: 60,
      contextId: "famille",
      peopleIds: [lucie],
    });
    expect(await contextOf(created.id)).toBe("famille");
    const outbox = (await db.pool.query<{ ics: string }>(`SELECT ics FROM calendar_outbox WHERE event_item_id = $1`, [created.id]))
      .rows[0]!;
    expect(outbox.ics).not.toMatch(/ATTENDEE/);
    expect((await listLinks(db.pool, created.id)).map((l) => [l.relation, l.item.id])).toEqual([["involves", lucie]]);

    const events = await personEvents(db.pool, lucie, new Date(Date.now() - 86_400_000), new Date(Date.now() + 30 * 86_400_000));
    const seen = new Map(events.upcoming.map((e) => [e.title, e.how]));
    expect(seen.get("Avec Lucie")).toBe("lié");
    expect(seen.get("Dîner (déplacé)")).toBe("invité");
    // Tom n'est pas invité au dîner : il n'y apparaît pas, ni personne d'autre de son cercle.
    const diner = await eventByTitle("Dîner (déplacé)");
    expect((await eventPeople(db.pool, diner)).map((p) => [p.name, p.how])).toEqual([["Lucie Exemple", "invité"]]);
    await expect(
      runAction(db.pool, owner, "calendar.event.create", { title: "X", startDate: day, startTime: "10:00", peopleIds: [diner] }),
    ).rejects.toThrow(/personne introuvable/);
  });

  it("une tâche replanifiée garde un seul créneau, foyer ou projet (une tâche, un seul endroit)", async () => {
    const menage = await runAction(db.pool, owner, "tasks.create", { title: "Aspirateur (foyer)", contextId: "foyer" });
    const projet = await runAction(db.pool, owner, "tasks.create", { title: "Dossier subside", contextId: "tigerstorm" });
    for (const id of [menage.id, projet.id]) {
      await runAction(db.pool, owner, "tasks.plan", { id, slot: { date: addDays(today, 4), time: "10:00", durationMinutes: 45 } });
      await runAction(db.pool, owner, "tasks.plan", { id, slot: { date: addDays(today, 5), time: "11:00" } });
    }
    const slots = async (id: string) => (await listLinks(db.pool, id)).filter((l) => l.relation === "planned_in" && l.outgoing);
    const household = await slots(menage.id);
    expect(household).toHaveLength(1);
    const moved = await getCalendarEvent(db.pool, household[0]!.item.id);
    expect(localDate(moved!.start)).toBe(addDays(today, 5));
    expect((moved!.end.getTime() - moved!.start.getTime()) / 60_000).toBe(45);
    expect(await slots(projet.id)).toHaveLength(1);

    // Rangée dans une période de flow, la tâche perd son créneau ; replacée dans un créneau, elle quitte la période.
    const block = await createFlowBlock(
      db.pool,
      { label: "Dossiers", weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: "09:00", endTime: "11:00" },
      "owner",
    );
    await assignTaskToFlow(db.pool, { taskId: projet.id, blockId: block.id, date: addDays(today, 6) }, "owner");
    const liveSlots = async (id: string) =>
      (
        await db.pool.query(
          `SELECT 1 FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id JOIN items i ON i.id = e.item_id
            WHERE l.from_item_id = $1 AND l.relation = 'planned_in' AND i.archived_at IS NULL AND e.sync_state <> 'pending_delete'`,
          [id],
        )
      ).rowCount;
    expect(await liveSlots(projet.id)).toBe(0);
    let placed = (await listPlacedTasks(db.pool, today)).find((t) => t.id === projet.id);
    expect(placed).toMatchObject({ date: addDays(today, 6), place: "flow", flowLabel: "Dossiers", time: null, done: false });
    await runAction(db.pool, owner, "tasks.plan", { id: projet.id, slot: { date: addDays(today, 7), time: "15:30" } });
    expect((await listFlowTasks(db.pool, today, addDays(today, 14))).some((t) => t.id === projet.id)).toBe(false);
    placed = (await listPlacedTasks(db.pool, today)).find((t) => t.id === projet.id);
    expect(placed).toMatchObject({ date: addDays(today, 7), place: "slot", time: "15:30", flowLabel: null });
    // Un jour seul, sans heure ni période.
    const seule = await runAction(db.pool, owner, "tasks.create", { title: "Acheter des cartouches", plannedOn: addDays(today, 2) });
    expect((await listPlacedTasks(db.pool, today)).find((t) => t.id === seule.id)).toMatchObject({ place: "day", time: null });
    // Le créneau d'une tâche faite reste reconnu comme tel.
    const slot = (await slots(projet.id)).at(-1)!.item.id;
    await runAction(db.pool, owner, "tasks.update", { id: projet.id, patch: { status: "done" } });
    expect((await doneTaskSlots(db.pool, [slot])).get(slot)).toBe(projet.id);
  });

  it("vacances : le séjour qui couvre un rendez-vous suit le changement de ses dates", async () => {
    const trip = await runAction(db.pool, owner, "travel.trip.create", {
      title: "Séjour d'essai",
      startsOn: addDays(today, 10),
      endsOn: addDays(today, 14),
    });
    expect((await tripsCovering(db.pool, addDays(today, 12))).map((t) => t.id)).toEqual([trip.id]);
    await runAction(db.pool, owner, "travel.trip.update", {
      id: trip.id,
      patch: { startsOn: addDays(today, 20), endsOn: addDays(today, 24) },
    });
    expect(await tripsCovering(db.pool, addDays(today, 12))).toEqual([]);
    expect((await tripsCovering(db.pool, addDays(today, 21))).map((t) => t.id)).toEqual([trip.id]);
  });

  it("après tout cela, aucune carte projet pour une catégorie", async () => {
    const ids = (await loadProjectCards(db.pool, today, new Date())).map((c) => c.id);
    for (const id of ["couple", "famille", "amis", "foyer", "vacances", "perso"]) expect(ids).not.toContain(id);
    expect(ids).toContain("tigerstorm");
  });
});
