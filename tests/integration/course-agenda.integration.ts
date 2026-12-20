import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { addDays, localDate, zonedTimeToInstant } from "@/lib/time";
import { runAction } from "@/actions/run";
import { connectICloud } from "@/connectors/calendar-accounts";
import { deleteLocalEvent, updateLocalEvent } from "@/domains/calendar/events";
import { pullCalendars, pushOutbox } from "@/domains/calendar/sync";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import { createExercise, createRoutine, setRoutineExercises } from "@/domains/sport/plan";
import {
  cancelPlannedSession,
  completePlannedSession,
  eventOfSession,
  listPlannedSessions,
  planSession,
  plannedSessionOfEvent,
} from "@/domains/sport/planning";
import { createRunTemplateFromPreset, getRunTemplate, listRunTemplates, updateRunTemplate } from "@/domains/sport/run-templates";
import { formatBlocks, RUN_PRESETS } from "@/domains/sport/running";
import { getWorkout, listWorkouts, recordArrival, workoutFacts } from "@/domains/sport/workouts";
import { FakeCalendarServer } from "../support/fake-calendar";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 42 : modèles de sortie, séances planifiées dans l'agenda, lien
 * séance ⇄ rendez-vous, déplacement, annulation, répétition, séance libre et
 * rapprochement d'un import d'Apple Santé sans double compte. Données FICTIVES.
 */
let db: TestDatabase;
let server: FakeCalendarServer;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const day = (n: number) => addDays(today, -n);
const at = (date: string, time: string) => zonedTimeToInstant(date, time);
const hae = (d: Date) => `${d.toISOString().slice(0, 19).replace("T", " ")} +0000`;
const healthWorkout = (id: string, name: string, start: Date, minutes: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  start: hae(start),
  end: hae(new Date(start.getTime() + minutes * 60_000)),
  duration: minutes * 60,
  ...extra,
});
const ingest = (workouts: unknown[]) => ingestHealthExport(db.pool, keyring, { data: { workouts, metrics: [] } });
const done = async () => (await workoutFacts(db.pool)).length;
const push = () => pushOutbox(db.pool, "icloud", async () => server, { actor: "connector:icloud" });

let intervals: string;
let routineA: string;

beforeAll(async () => {
  db = await createTestDatabase("course_agenda");
  server = new FakeCalendarServer();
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
  const bench = await createExercise(db.pool, { name: "Développé couché", equipment: "barbell", primaryMuscles: ["chest"] }, "owner");
  routineA = (await createRoutine(db.pool, { name: "A — Poussée (essai)", content: "Échauffement épaules" }, "owner")).id;
  await setRoutineExercises(db.pool, routineA, { exercises: [{ exerciseId: bench, sets: 4, targetMin: 8, load: 62.5 }] }, "owner");
});

afterAll(async () => {
  await db?.drop();
});

describe("modèles de sortie", () => {
  it("footing, fractionné, tempo, sortie longue : des blocs en durée ou distance, avec récupération", async () => {
    for (const kind of ["easy", "intervals", "tempo", "long"] as const) await createRunTemplateFromPreset(db.pool, kind, "owner");
    const templates = await listRunTemplates(db.pool);
    expect(templates.map((t) => t.name)).toEqual(["Footing", "Fractionné", "Tempo", "Sortie longue"]);
    intervals = templates[1]!.id;
    expect(formatBlocks(templates[1]!.blocks)).toBe(
      "Échauffement 15 min facile · 6 × 400 m rapide, récup 1 min 30 · Retour au calme 10 min facile",
    );
    // Ajuster : 8 × 400 m.
    const blocks = RUN_PRESETS.intervals.map((b) => (b.kind === "main" ? { ...b, repeats: 8 } : b));
    await updateRunTemplate(db.pool, intervals, { kind: "intervals", name: "Fractionné 8 × 400", blocks }, "owner");
    expect((await getRunTemplate(db.pool, intervals))!.blocks[1]!.repeats).toBe(8);
    // Une récupération sans répétition n'a pas de sens.
    await expect(
      updateRunTemplate(
        db.pool,
        intervals,
        {
          kind: "intervals",
          name: "X",
          blocks: [{ kind: "main", repeats: 1, effort: { unit: "meters", value: 1000 }, recovery: { unit: "seconds", value: 60 } }],
        },
        "owner",
      ),
    ).rejects.toThrow();
  });
});

describe("planifier dans l'agenda", () => {
  it("un rendez-vous au titre générique, sans note : aucun exercice privé ne part vers Apple ; le lien se lit dans les deux sens", async () => {
    const course = await planSession(db.pool, { section: "course", runTemplateId: intervals, date: day(5), time: "18:00" }, "owner");
    const salle = await planSession(
      db.pool,
      { section: "salle", routineId: routineA, date: day(5), time: "07:00", durationMinutes: 60 },
      "owner",
    );
    const [c] = course.sessions;
    // Depuis la séance, le rendez-vous ; depuis le rendez-vous, la séance.
    expect((await eventOfSession(db.pool, c!.workoutId))!.id).toBe(c!.eventId);
    expect(await plannedSessionOfEvent(db.pool, c!.eventId)).toMatchObject({
      workoutId: c!.workoutId,
      name: "Fractionné 8 × 400",
      section: "course",
      state: "missed",
    });
    // Durée réservée d'après le modèle : 25 min + 3,2 km à 7 min/km + récupérations → arrondie au quart d'heure.
    const planned = (await listPlannedSessions(db.pool, { includeCancelled: true })).find((p) => p.workoutId === c!.workoutId)!;
    expect((planned.end!.getTime() - planned.start.getTime()) / 60_000).toBe(60);

    await push();
    const sent = [...server.allObjects()].map((o) => o.ics).join("\n");
    // Les seuls champs de texte d'un rendez-vous : chacun est générique, et il n'y a ni note ni lieu.
    const texts = sent.split(/\r?\n/).filter((line) => /^(SUMMARY|DESCRIPTION|LOCATION|COMMENT|X-[A-Z-]+)[;:]/.test(line));
    expect(new Set(texts)).toEqual(new Set(["SUMMARY:Course — fractionné", "SUMMARY:Salle"]));
    for (const secret of ["Poussée", "Développé", "62,5", "× 400", "400 m", "Échauffement", "Fractionné 8"])
      expect(sent).not.toContain(secret);
    // Une séance prévue ne compte nulle part.
    expect(await done()).toBe(0);
    expect(await listWorkouts(db.pool)).toEqual([]);
    // Rien ne reste prévu à ce créneau : le test suivant y rapproche sa propre séance.
    await cancelPlannedSession(db.pool, salle.sessions[0]!.workoutId, {}, "owner");
    await cancelPlannedSession(db.pool, c!.workoutId, {}, "owner");
  });

  it("rapprochement d'un import réel : la séance prévue devient la séance, sans double compte ; un renvoi ne recrée rien", async () => {
    const { sessions } = await planSession(db.pool, { section: "course", runTemplateId: intervals, date: day(5), time: "18:00" }, "owner");
    const start = new Date(at(day(5), "18:00").getTime() + 20 * 60_000);
    const run = healthWorkout("E2E-PLAN-RUN-1", "Outdoor Run", start, 50, { distance: { qty: 8.1, units: "km" } });
    const before = await done();
    expect((await ingest([run])).workouts).toMatchObject({ created: 0, merged: 1 });
    const workout = (await getWorkout(db.pool, sessions[0]!.workoutId))!;
    expect(workout).toMatchObject({ status: "done", runTemplateId: intervals, distanceM: 8100, source: "apple_health" });
    expect(workout.runSnapshot).toMatchObject({ name: "Fractionné 8 × 400", kind: "intervals" });
    expect(await done()).toBe(before + 1);
    expect((await listWorkouts(db.pool, { sport: "running" })).filter((w) => w.status === "done")).toHaveLength(1);
    // Plus prévue ; le lien vers le rendez-vous reste : la séance faite sait d'où elle venait.
    expect((await listPlannedSessions(db.pool)).some((p) => p.workoutId === workout.id)).toBe(false);
    expect((await eventOfSession(db.pool, workout.id))!.id).toBe(sessions[0]!.eventId);
    // Un renvoi du même enregistrement ne recrée rien.
    expect((await ingest([run])).workouts).toMatchObject({ created: 0, updated: 0, merged: 0 });
    expect(await done()).toBe(before + 1);
  });

  it("déplacement : le rendez-vous déplacé déplace la séance attendue", async () => {
    const { sessions } = await planSession(db.pool, { section: "course", date: day(8), time: "18:00", durationMinutes: 45 }, "owner");
    const s = sessions[0]!;
    await updateLocalEvent(db.pool, s.eventId, { startDate: day(7), startTime: "07:00", endDate: day(7), endTime: "07:45" }, "owner");
    expect((await listPlannedSessions(db.pool)).find((p) => p.workoutId === s.workoutId)!.start).toEqual(at(day(7), "07:00"));
    // Une course à l'ancienne heure n'est pas celle-là.
    expect((await ingest([healthWorkout("E2E-PLAN-OLD", "Outdoor Run", at(day(8), "18:05"), 40)])).workouts).toMatchObject({
      created: 1,
      merged: 0,
    });
    // À la nouvelle heure, si.
    expect((await ingest([healthWorkout("E2E-PLAN-NEW", "Outdoor Run", at(day(7), "07:10"), 40)])).workouts).toMatchObject({
      created: 0,
      merged: 1,
    });
    expect((await getWorkout(db.pool, s.workoutId))!.status).toBe("done");
  });

  it("annulation dans l'agenda : la séance prévue est annulée et rien ne s'y rattache", async () => {
    const { sessions } = await planSession(db.pool, { section: "course", date: day(10), time: "12:00" }, "owner");
    await deleteLocalEvent(db.pool, sessions[0]!.eventId, "owner");
    expect((await listPlannedSessions(db.pool)).some((p) => p.workoutId === sessions[0]!.workoutId)).toBe(false);
    expect(
      (await listPlannedSessions(db.pool, { includeCancelled: true })).find((p) => p.workoutId === sessions[0]!.workoutId)!.state,
    ).toBe("cancelled");
    expect((await ingest([healthWorkout("E2E-PLAN-CANCELLED", "Outdoor Run", at(day(10), "12:05"), 30)])).workouts).toMatchObject({
      created: 1,
      merged: 0,
    });
    await expect(completePlannedSession(db.pool, sessions[0]!.workoutId, {}, "owner")).rejects.toThrow(/annulée/);
  });

  it("répétition : chaque semaine, une séance et un rendez-vous ; annuler la suite garde les précédentes", async () => {
    const { sessions, seriesId } = await planSession(
      db.pool,
      { section: "course", runTemplateId: intervals, date: day(21), time: "19:00", weeks: 3 },
      "owner",
    );
    expect(seriesId).not.toBeNull();
    expect(sessions.map((s) => s.date)).toEqual([day(21), day(14), day(7)]);
    expect(new Set(sessions.map((s) => s.eventId)).size).toBe(3);
    expect(await cancelPlannedSession(db.pool, sessions[1]!.workoutId, { scope: "following" }, "owner")).toEqual({ cancelled: 2 });
    const left = (await listPlannedSessions(db.pool)).filter((p) => p.seriesId === seriesId);
    expect(left.map((p) => p.workoutId)).toEqual([sessions[0]!.workoutId]);
    expect((await ingest([healthWorkout("E2E-PLAN-SERIES-1", "Outdoor Run", at(day(21), "19:15"), 55)])).workouts).toMatchObject({
      merged: 1,
    });
  });

  it("séance libre (Autres) : le même sport seulement ; « C'est fait » à la main, jamais pour une séance à venir", async () => {
    const free = await planSession(
      db.pool,
      { section: "autres", sport: "cycling", date: day(4), time: "10:00", durationMinutes: 90 },
      "owner",
    );
    expect((await getWorkout(db.pool, free.sessions[0]!.workoutId))!.title).toBe("Vélo (prévue)");
    expect((await ingest([healthWorkout("E2E-PLAN-SWIM", "Pool Swim", at(day(4), "10:10"), 30)])).workouts).toMatchObject({
      created: 1,
      merged: 0,
    });
    expect((await ingest([healthWorkout("E2E-PLAN-BIKE", "Outdoor Cycling", at(day(4), "10:20"), 80)])).workouts).toMatchObject({
      merged: 1,
    });

    const walk = await planSession(
      db.pool,
      { section: "autres", sport: "walking", date: day(3), time: "17:00", durationMinutes: 40 },
      "owner",
    );
    const before = await done();
    const doneWalk = await completePlannedSession(db.pool, walk.sessions[0]!.workoutId, {}, "owner");
    expect(doneWalk).toMatchObject({ status: "done", durationSeconds: 40 * 60, startedAt: at(day(3), "17:00") });
    expect(await done()).toBe(before + 1);
    const later = await planSession(db.pool, { section: "autres", sport: "walking", date: addDays(today, 3), time: "17:00" }, "owner");
    await expect(completePlannedSession(db.pool, later.sessions[0]!.workoutId, {}, "owner")).rejects.toThrow(/pas encore eu lieu/);
    await cancelPlannedSession(db.pool, later.sessions[0]!.workoutId, {}, "owner");
  });

  it("salle : l'arrivée reprend la séance prévue, la montre la confirme, une seule séance avec sa séance type figée", async () => {
    const { sessions } = await planSession(
      db.pool,
      { section: "salle", routineId: routineA, date: day(2), time: "18:00", durationMinutes: 75 },
      "owner",
    );
    const s = sessions[0]!;
    const arrival = await recordArrival(db.pool, { lieu: "Salle Exemple" }, "owner", { now: at(day(2), "17:55") });
    expect(arrival.workout.id).toBe(s.workoutId);
    expect(arrival.workout.status).toBe("pending");
    const before = await done();
    expect(
      (await ingest([healthWorkout("E2E-PLAN-GYM", "Traditional Strength Training", at(day(2), "18:05"), 60)])).workouts,
    ).toMatchObject({ merged: 1, created: 0 });
    const gym = (await getWorkout(db.pool, s.workoutId))!;
    expect(gym).toMatchObject({ status: "done", routineId: routineA });
    expect(gym.routineSnapshot!.exercises.map((e) => e.name)).toEqual(["Développé couché"]);
    expect(await done()).toBe(before + 1);
    expect(await eventOfSession(db.pool, s.workoutId)).not.toBeNull();
  });
});

describe("droits", () => {
  it("planifier et annuler attendent Alex (un rendez-vous part vers Apple) ; « c'est fait » est interdit aux agents", async () => {
    const agent = { kind: "agent", agentId: "assistant" } as const;
    await expect(runAction(db.pool, agent, "sport.session.plan", { section: "trek", date: day(1), time: "09:00" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const { sessions } = await planSession(db.pool, { section: "trek", date: day(1), time: "09:00" }, "owner");
    await expect(runAction(db.pool, agent, "sport.session.complete", { id: sessions[0]!.workoutId })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, agent, "sport.session.cancel", { id: sessions[0]!.workoutId })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const { id } = await runAction(db.pool, agent, "sport.run_template.preset", { kind: "tempo" });
    expect(id).toBeTruthy();
    const events = (await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'sport.plan_changed'`)).rows;
    expect(JSON.stringify(events)).not.toMatch(/Fractionné|Poussée|400/);
  });
});
