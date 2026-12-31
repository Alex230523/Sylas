import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { addDays, localDate, localTime, startOfWeek } from "@/lib/time";
import { runAction } from "@/actions/run";
import { connectICloud } from "@/connectors/calendar-accounts";
import { getCalendarEvent } from "@/domains/calendar/events";
import { pullCalendars } from "@/domains/calendar/sync";
import { createExercise, createRoutine, setRoutineExercises } from "@/domains/sport/plan";
import { cancelPlannedSession, listPlannedSessions, planSession, shiftPlannedSession } from "@/domains/sport/planning";
import { loadPlannedSheet, loadWeekPlan } from "@/domains/sport/week-plan-store";
import { createManualWorkout } from "@/domains/sport/workouts";
import { FakeCalendarServer } from "../support/fake-calendar";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan de la semaine (refonte du 30/12/2026, lot 4), contre une vraie base : la semaine jour par jour,
 * la fenêtre d'une séance prévue, et « décaler » qui déplace la séance et son rendez-vous. Données fictives.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const day = (n: number) => addDays(today, n);
let routine = "";
let session = "";
let eventId = "";

beforeAll(async () => {
  db = await createTestDatabase("sport_plan_semaine");
  const server = new FakeCalendarServer();
  server.addCalendar("home", "Calendrier");
  await connectICloud(
    db.pool,
    keyring,
    { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
    "owner",
    {},
    async () => server,
  );
  await withTransaction(db.pool, (client) => pullCalendars(client, "icloud", server, { actor: "connector:icloud" }));
  const press = await createExercise(db.pool, { name: "Développé fictif", equipment: "barbell", primaryMuscles: ["chest"] }, "owner");
  routine = (await createRoutine(db.pool, { name: "A — Essai", content: null }, "owner")).id;
  await setRoutineExercises(db.pool, routine, { exercises: [{ exerciseId: press, sets: 4, targetMin: 8, load: 60 }] }, "owner");
  const planned = await planSession(
    db.pool,
    { section: "salle", routineId: routine, date: day(1), time: "18:00", durationMinutes: 75 },
    "owner",
  );
  session = planned.sessions[0]!.workoutId;
  eventId = planned.sessions[0]!.eventId;
  await createManualWorkout(db.pool, { sport: "running", day: day(-1), time: "07:00", durationMinutes: 40, distanceKm: 7 }, "owner");
});
afterAll(async () => {
  await db?.drop();
});

describe("semaine jour par jour", () => {
  it("mêle ce qui est fait et ce qui est prévu, chacun à son jour", async () => {
    const from = addDays(today, -6);
    const weeks = await Promise.all([
      loadWeekPlan(db.pool, startOfWeek(day(-1)), today),
      loadWeekPlan(db.pool, startOfWeek(day(1)), today),
    ]);
    const entries = weeks.flatMap((w) => w.week.days.flatMap((d) => d.entries)).filter((e) => e.day >= from);
    const byId = new Map(entries.map((e) => [e.id, e]));
    expect(byId.get(session)).toMatchObject({
      state: "planned",
      section: "salle",
      name: "A — Essai",
      day: day(1),
      time: "18:00",
      minutes: 75,
      hard: true,
    });
    expect([...byId.values()].find((e) => e.state === "done")).toMatchObject({ section: "course", day: day(-1), minutes: 40, hard: false });
    expect(weeks[0]!.readiness).toBeNull();
  });
});

describe("fenêtre d'une séance prévue", () => {
  it("montre le rendez-vous, le programme et les jours libres", async () => {
    const sheet = (await loadPlannedSheet(db.pool, session))!;
    expect(sheet.event).toMatchObject({ id: eventId, calendarName: "Calendrier" });
    expect(sheet.minutes).toBe(75);
    expect(sheet.program).toEqual([{ name: "Développé fictif", detail: expect.stringContaining("4 × 8") }]);
    expect(sheet.freeDays).not.toContain(day(1));
    expect(sheet.freeDays[0]).toBe(day(2));
    expect(sheet.last).toBeNull();
  });

  it("une séance inconnue rend null", async () => {
    expect(await loadPlannedSheet(db.pool, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("décaler une séance prévue", () => {
  it("déplace la séance et son rendez-vous, à la même heure et pour la même durée", async () => {
    expect(await shiftPlannedSession(db.pool, session, { date: day(3) }, "owner")).toEqual({ date: day(3) });
    const moved = (await listPlannedSessions(db.pool)).find((p) => p.workoutId === session)!;
    expect([localDate(moved.start), localTime(moved.start)]).toEqual([day(3), "18:00"]);
    const event = (await getCalendarEvent(db.pool, eventId))!;
    expect([localDate(event.start), localTime(event.start), localTime(event.end)]).toEqual([day(3), "18:00", "19:15"]);
    expect(event.syncState).not.toBe("synced");
  });

  it("le dit au journal d'audit et aux événements, sans rien du contenu", async () => {
    const audit = (await listAudit(db.pool, { limit: 10 })).find((a) => a.action === "sport.session_moved");
    expect(audit?.details).toEqual({ days: 2 });
    const event = (await listEvents(db.pool, { limit: 1, type: "sport.plan_changed" }))[0];
    expect(event?.payload).toEqual({ what: "session", verb: "moved" });
  });

  it("refuse le passé, trop loin, une séance inconnue ou annulée", async () => {
    await expect(shiftPlannedSession(db.pool, session, { date: day(-1) }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(shiftPlannedSession(db.pool, session, { date: day(90) }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(shiftPlannedSession(db.pool, "00000000-0000-4000-8000-000000000000", { date: day(2) }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const other = await planSession(db.pool, { section: "course", date: day(4), time: "07:00" }, "owner");
    await cancelPlannedSession(db.pool, other.sessions[0]!.workoutId, {}, "owner");
    await expect(shiftPlannedSession(db.pool, other.sessions[0]!.workoutId, { date: day(5) }, "owner")).rejects.toMatchObject({
      code: expect.stringMatching(/NOT_FOUND|CONFLICT/),
    });
  });

  it("un agent ne décale pas seul : l'action attend la validation d'Alex", async () => {
    const agent = { kind: "agent", agentId: "assistant" } as const;
    await expect(runAction(db.pool, agent, "sport.session.shift", { id: session, date: day(5) })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const still = (await listPlannedSessions(db.pool)).find((p) => p.workoutId === session)!;
    expect(localDate(still.start)).toBe(day(3));
  });
});
