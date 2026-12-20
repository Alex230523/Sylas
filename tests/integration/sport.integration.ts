import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { getItem } from "@/lib/items/items";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate, weekdayOf, zonedTimeToInstant } from "@/lib/time";
import { morningAppendix } from "@/domains/assistant/briefings";
import { readMetric, readSleepHours } from "@/domains/health/metrics";
import { saveDailyMetrics } from "@/domains/health/metrics";
import { ingestHealthExport, listReceipts } from "@/domains/sport/apple-health";
import { addMaintenance, listEquipment, saveEquipment } from "@/domains/sport/equipment";
import { createGoal, listGoals, listMedals } from "@/domains/sport/goals";
import { createRoutine, updateSportSettings } from "@/domains/sport/plan";
import { getReadiness } from "@/domains/sport/readiness-store";
import {
  confirmWorkout,
  createManualWorkout,
  dismissWorkout,
  getWorkout,
  listWorkouts,
  recordArrival,
  removeWorkout,
  rotationState,
  updateWorkout,
} from "@/domains/sport/workouts";
import { authenticateCaptureToken, createCaptureToken } from "@/domains/tasks/capture";
import { getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { afterWorkoutRecorded, checkReadiness, maintenanceTasks } from "@/automations/sport-reminders";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Sport du lot 5 (ADR 0028) contre PostgreSQL : envois d'Apple Santé
 * (séances et mesures chiffrées), arrivée à la salle et fusion avec la
 * séance de la montre, rotation, objectifs, médailles, records, matériel,
 * forme du jour. Données fictives, dates relatives au jour du test.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const yesterday = addDays(today, -1);
let routineA = "";
let routineB = "";

/** Date au format de Health Auto Export (« yyyy-MM-dd HH:mm:ss Z »), en UTC. */
function hae(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace("T", " ")} +0000`;
}

function workout(id: string, name: string, start: Date, minutes: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id, name, start: hae(start), end: hae(new Date(start.getTime() + minutes * 60_000)), duration: minutes * 60, ...extra };
}

beforeAll(async () => {
  db = await createTestDatabase("sport");
});

afterAll(async () => {
  await db?.drop();
});

describe("forme du jour (avant toute séance)", () => {
  it("calcule la forme depuis les mesures chiffrées et propose une fois la version allégée, sans aucun chiffre", async () => {
    routineA = (
      await createRoutine(db.pool, { name: "A — Poussée", content: "Développé couché 4×8", lightContent: "3×8 sans échec" }, "owner")
    ).id;
    routineB = (await createRoutine(db.pool, { name: "B — Tirage", content: "Tractions 5×5" }, "owner")).id;
    await updateSportSettings(db.pool, { trainingWeekdays: [weekdayOf(today) + 1] }, "owner");
    const baseline = Array.from({ length: 7 }, (_, i) => addDays(today, -(i + 1)));
    await saveDailyMetrics(db.pool, keyring, [
      ...baseline.map((day) => ({ kind: "hrv" as const, day, value: 60 })),
      ...baseline.map((day) => ({ kind: "resting_hr" as const, day, value: 52 })),
      { kind: "hrv", day: today, value: 41 },
      { kind: "resting_hr", day: today, value: 53 },
      {
        kind: "sleep",
        day: today,
        value: { asleepHours: 5.5, inBedHours: 6, deepHours: 0.8, remHours: 1.2, coreHours: 3.5, awakeHours: 0.3, start: null, end: null },
      },
    ]);
    // Rien de lisible en base : ni la VFC, ni la durée de la nuit.
    const raw = await db.pool.query<{ value_encrypted: string }>(`SELECT value_encrypted FROM health_metrics`);
    expect(raw.rows.every((r) => r.value_encrypted.startsWith("v1.") && !/asleep|"v"|\{/.test(r.value_encrypted))).toBe(true);
    expect((await readSleepHours(db.pool, keyring, today, today))[0]?.value).toBe(5.5);

    const first = await checkReadiness(db.pool, keyring, today, false);
    expect(first).toEqual({ level: "low", notified: true });
    expect(await getReadiness(db.pool, today)).toMatchObject({ level: "low", reasons: ["short_night", "low_hrv"] });
    const second = await checkReadiness(db.pool, keyring, today, false);
    expect(second.notified).toBe(false);
    const notes = (await listNotifications(db.pool, { limit: 10 })).filter((n) => n.source === "sport");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: "Séance du jour : version allégée proposée", push: true, href: "/sport" });
    expect(`${notes[0]!.title} ${notes[0]!.body}`).not.toMatch(/\d+[,.]?\d* ?(h|ms|bpm)|nuit|VFC/);

    const appendix = await morningAppendix(db.pool, today);
    expect(appendix).toContain("Séance prévue aujourd'hui : A — Poussée (version allégée proposée).");

    await updateSportSettings(db.pool, { readinessEnabled: false }, "owner");
    expect((await checkReadiness(db.pool, keyring, today, false)).skipped).toMatch(/coupée/);
    await updateSportSettings(db.pool, { readinessEnabled: true }, "owner");
  });
});

describe("Apple Santé (Health Auto Export)", () => {
  const runStart = new Date(Date.now() - 26 * 3_600_000);
  const body = () => ({
    data: {
      workouts: [
        workout("W-RUN-1", "Outdoor Run", runStart, 45, {
          distance: { qty: 8.2, units: "km" },
          activeEnergyBurned: { qty: 520, units: "kcal" },
          heartRate: { avg: { qty: 152, units: "count/min" }, max: { qty: 176, units: "count/min" } },
          location: "Outdoor",
        }),
      ],
      metrics: [{ name: "step_count", units: "count", data: [{ date: hae(runStart), qty: 9876 }] }],
    },
  });

  it("range les séances et chiffre les mesures, en une transaction", async () => {
    const receipt = await ingestHealthExport(db.pool, keyring, body(), { automation: "SYLAS" });
    expect(receipt).toMatchObject({ workouts: { created: 1, updated: 0, merged: 0 }, metrics: 1, ignored: 0 });
    const [run] = await listWorkouts(db.pool, { sport: "running" });
    expect(run).toMatchObject({
      title: "Course à pied · 8,2 km",
      source: "apple_health",
      status: "done",
      avgHr: 152,
      fromAppleHealth: true,
    });
    expect((await getItem(db.pool, run!.id))?.source).toBe("apple-health");
    expect((await readMetric(db.pool, keyring, "steps", localDate(runStart), localDate(runStart)))[0]?.value).toBe(9876);
    expect((await listReceipts(db.pool))[0]).toMatchObject({ automation: "SYLAS", workoutsCreated: 1, metricsSaved: 1 });
    const events = await listEvents(db.pool, { limit: 20 });
    expect(events.find((e) => e.type === "health.metrics_received")?.payload).toEqual({ count: 1, kinds: ["steps"] });
    expect(events.find((e) => e.type === "sport.workout_recorded")?.payload).toEqual({
      source: "apple_health",
      sport: "running",
      via: "apple_health",
    });
    // Ni le nombre de pas, ni le nom d'origine de la séance dans le journal d'événements.
    expect(JSON.stringify(events)).not.toMatch(/9876|Outdoor Run/);
  });

  it("un renvoi ne crée pas de doublon et ne met à jour que ce qui a changé", async () => {
    expect((await ingestHealthExport(db.pool, keyring, body())).workouts).toEqual({ created: 0, updated: 0, merged: 0, duplicates: 0 });
    const changed = body();
    changed.data.workouts[0]!.distance = { qty: 8.4, units: "km" };
    expect((await ingestHealthExport(db.pool, keyring, changed)).workouts).toEqual({ created: 0, updated: 1, merged: 0, duplicates: 0 });
    expect((await listWorkouts(db.pool, { sport: "running" })).map((w) => w.title)).toEqual(["Course à pied · 8,4 km"]);
  });

  it("garde les corrections d'Alex, et une séance retirée ne revient pas", async () => {
    const [run] = await listWorkouts(db.pool, { sport: "running" });
    await updateWorkout(db.pool, run!.id, { notes: "Jambes lourdes", feeling: 2 }, "owner");
    await ingestHealthExport(db.pool, keyring, body());
    expect(await getWorkout(db.pool, run!.id)).toMatchObject({ notes: "Jambes lourdes", feeling: 2, distanceM: 8200 });
    await removeWorkout(db.pool, run!.id, "owner");
    expect((await ingestHealthExport(db.pool, keyring, body())).workouts.created).toBe(0);
    expect(await getWorkout(db.pool, run!.id)).toBeNull();
    expect(await listWorkouts(db.pool, { sport: "running" })).toEqual([]);
  });

  it("chaque jeton n'ouvre que sa porte", async () => {
    const { token } = await createCaptureToken(db.pool, { label: "iPhone (santé)", scope: "sante" }, "owner");
    expect(await authenticateCaptureToken(db.pool, token, "sante")).not.toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "sport")).toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "capture")).toBeNull();
  });
});

describe("arrivée à la salle et rotation", () => {
  // Ancrée à 9 h aujourd'hui (Bruxelles), pas à l'heure du test : lancées après 16 h, les arrivées « +8 h »
  // tombaient le lendemain, et l'objectif « Dix séances » (compté jusqu'à aujourd'hui) en perdait une.
  const arrival = zonedTimeToInstant(today, "09:00");

  it("note une séance à confirmer avec la séance suivante de la rotation, une seule fois", async () => {
    const first = await recordArrival(db.pool, { lieu: "Basic-Fit Exemple" }, "owner", { now: arrival });
    expect(first.created).toBe(true);
    expect(first.routine?.id).toBe(routineA);
    expect(first.workout).toMatchObject({
      status: "pending",
      source: "basic_fit",
      place: "Basic-Fit Exemple",
      title: "Séance A — Poussée (à confirmer)",
    });
    const again = await recordArrival(db.pool, {}, "owner", { now: new Date(arrival.getTime() + 20 * 60_000) });
    expect(again).toMatchObject({ created: false, workout: { id: first.workout.id } });
    expect((await rotationState(db.pool, today)).pending.map((w) => w.id)).toEqual([first.workout.id]);
  });

  it("la séance de la montre confirme l'arrivée : fusion, et la rotation avance", async () => {
    const start = new Date(arrival.getTime() + 15 * 60_000);
    const receipt = await ingestHealthExport(db.pool, keyring, {
      data: {
        workouts: [workout("W-GYM-1", "Traditional Strength Training", start, 55, { activeEnergyBurned: { qty: 310, units: "kcal" } })],
      },
    });
    expect(receipt.workouts).toEqual({ created: 0, updated: 0, merged: 1, duplicates: 0 });
    const [gym] = await listWorkouts(db.pool, { sport: "strength" });
    expect(gym).toMatchObject({ status: "done", routineId: routineA, source: "basic_fit", fromAppleHealth: true, durationSeconds: 3300 });
    expect(gym!.title).toBe("Séance A — Poussée");
    const state = await rotationState(db.pool, today);
    expect(state.pending).toEqual([]);
    expect(state.routines.map((r) => r.id)).toEqual([routineA, routineB]);
    // La suivante est B, quel que soit le jour.
    const next = await recordArrival(db.pool, {}, "owner", { now: new Date(arrival.getTime() + 4 * 3_600_000) });
    expect(next.routine?.id).toBe(routineB);
    await dismissWorkout(db.pool, next.workout.id, "owner");
    expect(await getWorkout(db.pool, next.workout.id)).toBeNull();
  });

  it("une arrivée confirmée à la main est faite ; une écartée ne fait pas avancer la rotation", async () => {
    const later = await recordArrival(db.pool, {}, "owner", { now: new Date(arrival.getTime() + 8 * 3_600_000) });
    expect(later.routine?.id).toBe(routineB);
    const done = await confirmWorkout(db.pool, later.workout.id, { durationMinutes: 50 }, "owner");
    expect(done).toMatchObject({ status: "done", durationSeconds: 3000, title: "Séance B — Tirage" });
    const events = await listEvents(db.pool, { type: "sport.workout_recorded", limit: 3 });
    expect(events[0]?.payload).toMatchObject({ via: "confirmation", source: "basic_fit" });
    await expect(confirmWorkout(db.pool, later.workout.id, {}, "owner")).rejects.toThrow(/déjà confirmée/);
  });

  it("une séance de musculation reçue sans arrivée prend la séance suivante, une par jour", async () => {
    const day = addDays(today, -3);
    const start = new Date(`${day}T17:00:00Z`);
    await ingestHealthExport(db.pool, keyring, {
      data: {
        workouts: [
          workout("W-GYM-2", "Functional Strength Training", start, 40),
          workout("W-GYM-3", "Core Training", new Date(start.getTime() + 50 * 60_000), 25),
        ],
      },
    });
    const sessions = await listWorkouts(db.pool, { from: day, to: day });
    expect(sessions.map((w) => w.routineId).sort()).toEqual([routineA, null].sort());
  });
});

describe("objectifs, médailles et records", () => {
  it("atteint un objectif, gagne une médaille et note un record, avec une notification chacun", async () => {
    const goalId = await createGoal(
      db.pool,
      {
        kind: "volume",
        title: "Dix séances en deux mois",
        metric: "sessions",
        target: 10,
        startsOn: addDays(today, -60),
        endsOn: addDays(today, 30),
      },
      "owner",
    );
    const raceId = await createGoal(
      db.pool,
      { kind: "race", title: "10 km fictifs", sport: "running", raceOn: yesterday, distanceKm: 10 },
      "owner",
    );
    // Des séances anciennes : elles comptent, mais ne notifient rien.
    // Quatre séances de salle plus haut ; cinq courses ici ; la dixième séance est la course d'hier.
    for (let i = 0; i < 5; i++) {
      await createManualWorkout(
        db.pool,
        { sport: "running", day: addDays(today, -(10 + i)), time: "07:00", durationMinutes: 30, distanceKm: 5 },
        "owner",
      );
    }
    const old = (await listWorkouts(db.pool, { sport: "running" }))[0]!;
    const client = await db.pool.connect();
    try {
      await afterWorkoutRecorded(client, old.id, "automation:seance-enregistree", new Date(), false);
    } finally {
      client.release();
    }
    expect((await listNotifications(db.pool, { limit: 20 })).filter((n) => n.title.startsWith("Nouveau record"))).toEqual([]);

    const run = await createManualWorkout(
      db.pool,
      { sport: "running", day: yesterday, time: "18:00", durationMinutes: 50, distanceKm: 10.2 },
      "owner",
    );
    const c2 = await db.pool.connect();
    let outcome;
    try {
      outcome = await afterWorkoutRecorded(c2, run, "automation:seance-enregistree", new Date(), false);
    } finally {
      c2.release();
    }
    expect(outcome.records).toEqual(["distance", "pace"]);
    expect(outcome.medals).toEqual(["seances-10"]);
    expect(outcome.goals.sort()).toEqual([goalId, raceId].sort());
    expect(await getWorkout(db.pool, run)).toMatchObject({ recordFlags: ["distance", "pace"] });
    const goals = await listGoals(db.pool, today);
    expect(goals.find((g) => g.id === raceId)).toMatchObject({ status: "achieved", resultItemId: run });
    expect((await listMedals(db.pool)).map((m) => m.code)).toEqual(["seances-10"]);
    const titles = (await listNotifications(db.pool, { limit: 20 })).map((n) => n.title);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Nouveau record : plus longue distance et meilleure allure (course à pied)",
        "Médaille : 10 séances",
        "Objectif atteint : Dix séances en deux mois",
        "Objectif atteint : 10 km fictifs",
      ]),
    );
    // Une seconde fois : rien de neuf.
    const c3 = await db.pool.connect();
    try {
      expect(await afterWorkoutRecorded(c3, run, "automation:seance-enregistree", new Date(), false)).toMatchObject({
        medals: [],
        goals: [],
      });
    } finally {
      c3.release();
    }
    expect((await listEvents(db.pool, { type: "sport.medal_earned", limit: 5 })).map((e) => e.payload)).toEqual([{ code: "seances-10" }]);
  });
});

describe("matériel et entretien", () => {
  it("compte les kilomètres sur les séances et rappelle l'entretien une seule fois", async () => {
    const bike = await saveEquipment(db.pool, null, { kind: "bike", name: "Vélo fictif", initialKm: 1000, isDefault: true }, "owner");
    await ingestHealthExport(db.pool, keyring, {
      data: {
        workouts: [
          workout("W-BIKE-1", "Outdoor Cycle", new Date(`${addDays(today, -2)}T08:00:00Z`), 150, { distance: { qty: 62.5, units: "km" } }),
        ],
      },
    });
    const [ride] = await listWorkouts(db.pool, { sport: "cycling" });
    expect(ride).toMatchObject({ equipmentId: bike, equipmentName: "Vélo fictif" });
    expect((await listEquipment(db.pool))[0]).toMatchObject({ km: 1062.5, sessions: 1 });

    const maintenance = await addMaintenance(db.pool, { equipmentId: bike, label: "Chaîne", intervalKm: 50, lastDoneKm: 1000 }, "owner");
    const first = await maintenanceTasks(db.pool, today, "automation:entretien-du-materiel", false);
    expect(first.created).toHaveLength(1);
    const task = await getTask(db.pool, first.created[0]!);
    expect(task?.title).toBe("Vélo « Vélo fictif » : Chaîne");
    expect((await maintenanceTasks(db.pool, today, "automation:entretien-du-materiel", false)).created).toEqual([]);

    await setTaskStatus(db.pool, task!.id, "done", "owner");
    expect((await maintenanceTasks(db.pool, today, "automation:entretien-du-materiel", false)).done).toBe(1);
    const row = (await listEquipment(db.pool))[0]!.maintenance.find((m) => m.id === maintenance)!;
    expect(row).toMatchObject({ lastDoneKm: 1062.5, sinceKm: 0, state: "ok", taskItemId: null });
  });
});
