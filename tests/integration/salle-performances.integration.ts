import { exerciseProgress } from "@/domains/sport/exercise-progress";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/lib/time";
import { runAction } from "@/actions/run";
import { createExercise, createRoutine, setRoutineExercises } from "@/domains/sport/plan";
import { addSet, listWorkoutSets, removeSet, todaySuggestion, updateSet, workoutPerformance } from "@/domains/sport/sets";
import { createManualWorkout, dismissWorkout, getWorkout, recordArrival } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 41 : séries réelles, dernière performance, records par exercice
 * et variante, corrections, muscles et séance suggérée. Données FICTIVES.
 */
let db: TestDatabase;
// Jour de référence : hier. Une séance « du jour à 6 h 30 » ne peut pas être dans le futur, et le
// domaine la refuserait si le test tournait entre minuit et l'heure dite.
const refDay = addDays(localDate(), -1);
const yesterday = addDays(refDay, -1);
const agent = { kind: "agent", agentId: "assistant" } as const;

let bench: string;
let closeGrip: string;
let pullups: string;
let plank: string;
let routineA: string;
let routineB: string;
let first: string;

beforeAll(async () => {
  db = await createTestDatabase("salle_perf");
  bench = await createExercise(
    db.pool,
    { name: "Développé couché", equipment: "barbell", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"] },
    "owner",
  );
  closeGrip = await createExercise(
    db.pool,
    { name: "Développé couché", variant: "prise serrée", equipment: "barbell", primaryMuscles: ["triceps"] },
    "owner",
  );
  pullups = await createExercise(db.pool, { name: "Tractions", primaryMuscles: ["back"], secondaryMuscles: ["biceps"] }, "owner");
  plank = await createExercise(db.pool, { name: "Gainage", primaryMuscles: ["abs"] }, "owner");
  routineA = (await createRoutine(db.pool, { name: "A — Poussée (essai)" }, "owner")).id;
  routineB = (await createRoutine(db.pool, { name: "B — Tirage (essai)" }, "owner")).id;
  await setRoutineExercises(
    db.pool,
    routineA,
    {
      exercises: [
        { exerciseId: bench, sets: 3, targetMin: 8, load: 60 },
        { exerciseId: plank, sets: 2, targetUnit: "seconds", targetMin: 45 },
      ],
    },
    "owner",
  );
  await setRoutineExercises(db.pool, routineB, { exercises: [{ exerciseId: pullups, sets: 4, targetMin: 6 }] }, "owner");
});

afterAll(async () => {
  await db?.drop();
});

describe("séries réelles", () => {
  it("données insuffisantes : sans série, la séance montre ce qui était prévu, sans dernière fois ni record", async () => {
    first = await createManualWorkout(
      db.pool,
      { sport: "strength", day: yesterday, time: "18:00", durationMinutes: 60, routineId: routineA },
      "owner",
    );
    const snapshot = (await getWorkout(db.pool, first))!.routineSnapshot;
    const perf = await workoutPerformance(db.pool, first, snapshot);
    expect(perf.exercises.map((e) => [e.name, e.planned?.sets, e.sets.length, e.summary.sessions])).toEqual([
      ["Développé couché", 3, 0, 0],
      ["Gainage", 2, 0, 0],
    ]);
    expect(perf.muscles).toEqual({ primary: ["chest", "abs"], secondary: ["triceps"], source: "planned" });
    // Une séance sans séance type ni série ne dit rien des muscles.
    const bare = await createManualWorkout(db.pool, { sport: "strength", day: yesterday, time: "07:00", durationMinutes: 30 }, "owner");
    expect((await workoutPerformance(db.pool, bare, null)).muscles.source).toBeNull();
  });

  it("chaque série notée, avec un exercice hors programme et un exercice sans charge", async () => {
    for (const [amount, load] of [
      [8, 60],
      [8, 60],
      [7, 60],
    ] as const)
      await addSet(db.pool, first, { exerciseId: bench, amount, load }, "owner");
    await addSet(db.pool, first, { exerciseId: plank, targetUnit: "seconds", amount: 45 }, "owner");
    await addSet(db.pool, first, { exerciseId: pullups, amount: 10 }, "owner");
    await addSet(db.pool, first, { exerciseId: pullups, amount: 6, load: 10, loadUnit: "lb" }, "owner");
    const sets = await listWorkoutSets(db.pool, first);
    expect(sets.map((s) => [s.name, s.exercisePosition, s.setNumber, s.amount, s.load, s.loadUnit])).toEqual([
      ["Développé couché", 1, 1, 8, 60, "kg"],
      ["Développé couché", 1, 2, 8, 60, "kg"],
      ["Développé couché", 1, 3, 7, 60, "kg"],
      ["Gainage", 2, 1, 45, null, "kg"],
      ["Tractions", 3, 1, 10, null, "kg"],
      ["Tractions", 3, 2, 6, 10, "lb"],
    ]);
    const perf = await workoutPerformance(db.pool, first, (await getWorkout(db.pool, first))!.routineSnapshot);
    expect(perf.exercises.map((e) => [e.name, e.planned ? "prévu" : "ajouté"])).toEqual([
      ["Développé couché", "prévu"],
      ["Gainage", "prévu"],
      ["Tractions", "ajouté"],
    ]);
    expect(perf.muscles.source).toBe("sets");
    expect(perf.muscles.primary).toEqual(expect.arrayContaining(["chest", "abs", "back"]));
    const pull = perf.exercises.find((e) => e.exerciseId === pullups)!.summary;
    expect(pull.maxLoad).toMatchObject({ load: 10, loadUnit: "lb" });
    expect(pull.repsAtLoad.map((r) => [r.load, r.reps])).toEqual([
      [10, 6],
      [null, 10],
    ]);
    expect(pull.bestVolume.map((v) => v.unit)).toEqual(["kg", "reps"]);
  });

  it("la séance suivante voit la dernière fois et les records ; une variante a les siens", async () => {
    const second = await createManualWorkout(
      db.pool,
      { sport: "strength", day: refDay, time: "07:30", durationMinutes: 55, routineId: routineA },
      "owner",
    );
    await addSet(db.pool, second, { exerciseId: bench, amount: 5, load: 65 }, "owner");
    await addSet(db.pool, second, { exerciseId: closeGrip, amount: 10, load: 40 }, "owner");
    const perf = await workoutPerformance(db.pool, second, (await getWorkout(db.pool, second))!.routineSnapshot);
    const b = perf.exercises.find((e) => e.exerciseId === bench)!.summary;
    expect(b.sessions).toBe(2);
    expect(b.last!.workoutId).toBe(first);
    expect(b.last!.sets.map((s) => s.amount)).toEqual([8, 8, 7]);
    expect(b.maxLoad).toMatchObject({ load: 65, workoutId: second });
    expect(b.repsAtLoad.map((r) => [r.load, r.reps])).toEqual([
      [65, 5],
      [60, 8],
    ]);
    // Conseil de charge (30/12) : la dernière fois, 8, 8, 7 à 60 kg pour 3 × 8 visés : presque réussi, même charge.
    const advice = perf.exercises.find((e) => e.exerciseId === bench)!.advice!;
    expect(advice).toMatchObject({ sets: 3, amount: 8, load: 60, loadUnit: "kg", reason: "retry", text: "3 × 8 à 60 kg" });
    expect(advice.why).toMatch(/Presque réussi/);
    // Forme basse aujourd'hui : une série de moins. Palier de l'exercice : sans effet tant que rien ne monte.
    const low = await workoutPerformance(db.pool, second, (await getWorkout(db.pool, second))!.routineSnapshot, { readiness: "low" });
    expect(low.exercises.find((e) => e.exerciseId === bench)!.advice).toMatchObject({ sets: 2, load: 60, held: "one_set_less" });
    // Un exercice ajouté pendant la séance n'a pas de cible : pas de conseil.
    expect(perf.exercises.find((e) => e.exerciseId === closeGrip)!.advice).toBeNull();
    const close = perf.exercises.find((e) => e.exerciseId === closeGrip)!;
    expect(close).toMatchObject({ variant: "prise serrée", planned: null });
    expect(close.summary).toMatchObject({ sessions: 1, last: null, maxLoad: { load: 40 } });
  });

  it("suivi d'un exercice : ses séances, la charge de travail, réussi ou presque, et le conseil pour la prochaine fois", async () => {
    const progress = (await exerciseProgress(db.pool, bench))!;
    expect(progress.exercise).toMatchObject({ name: "Développé couché", starred: false, loadStep: null });
    expect(progress.routine).toMatchObject({ name: "A — Poussée (essai)" });
    expect(progress.target).toEqual({ sets: 3, amount: 8, load: 60, loadUnit: "kg" });
    expect(progress.total).toBe(2);
    // 8, 8, 7 à 60 kg : presque ; puis une seule série de 5 à 65 kg : presque aussi.
    expect(progress.sessions.map((s) => [s.load, s.amounts, s.result])).toEqual([
      [60, [8, 8, 7], "almost"],
      [65, [5], "almost"],
    ]);
    // Deux charges différentes : pas « deux échecs à la même charge », donc même charge que la dernière fois.
    expect(progress.advice).toMatchObject({ load: 65, sets: 3, reason: "retry", text: "3 × 8 à 65 kg" });
    expect((await exerciseProgress(db.pool, bench, { readiness: "low" }))!.advice).toMatchObject({ sets: 2, held: "one_set_less" });
    // Hors de toute séance type : l'historique, sans cible ni conseil.
    const close = (await exerciseProgress(db.pool, closeGrip))!;
    expect(close).toMatchObject({ routine: null, target: null, advice: null, total: 1 });
    expect(close.sessions[0]).toMatchObject({ load: 40, result: null });
    // Sans charge : une cible en secondes, rien à charger.
    expect((await exerciseProgress(db.pool, plank))!.advice).toMatchObject({ load: null, reason: "no_load" });
    expect(await exerciseProgress(db.pool, "pas-un-identifiant")).toBeNull();
    expect(await exerciseProgress(db.pool, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("corriger ou invalider une série recalcule tout ; retirer garde les numéros continus", async () => {
    const [s1, s2, s3] = (await listWorkoutSets(db.pool, first)).filter((s) => s.exerciseId === bench);
    await updateSet(db.pool, s1!.id, { load: 100 }, "owner");
    let b = (await workoutPerformance(db.pool, first, null)).exercises[0]!.summary;
    expect(b.maxLoad).toMatchObject({ load: 100, workoutId: first });
    await updateSet(db.pool, s1!.id, { invalid: true }, "owner");
    b = (await workoutPerformance(db.pool, first, null)).exercises[0]!.summary;
    expect(b.maxLoad!.load).toBe(65);
    expect(b.bestVolume.find((v) => v.unit === "kg")!.value).toBe(8 * 60 + 7 * 60);
    // Une série invalidée reste visible, marquée.
    expect((await listWorkoutSets(db.pool, first)).find((s) => s.id === s1!.id)!.invalid).toBe(true);
    await updateSet(db.pool, s1!.id, { invalid: false, load: 60 }, "owner");
    await removeSet(db.pool, s2!.id, "owner");
    expect((await listWorkoutSets(db.pool, first)).filter((s) => s.exerciseId === bench).map((s) => [s.id, s.setNumber])).toEqual([
      [s1!.id, 1],
      [s3!.id, 2],
    ]);
  });

  it("une arrivée pas encore confirmée reçoit des séries ; une séance écartée, un exercice retiré, non", async () => {
    const { workout } = await recordArrival(db.pool, { lieu: "Salle Exemple" }, "owner", { now: new Date(Date.now() - 30 * 60_000) });
    await addSet(db.pool, workout.id, { exerciseId: pullups, amount: 8 }, "owner");
    expect(await listWorkoutSets(db.pool, workout.id)).toHaveLength(1);
    await dismissWorkout(db.pool, workout.id, "owner");
    await expect(addSet(db.pool, workout.id, { exerciseId: pullups, amount: 8 }, "owner")).rejects.toThrow(/introuvable/);
    await expect(addSet(db.pool, first, { exerciseId: "00000000-0000-4000-8000-000000000000", amount: 8 }, "owner")).rejects.toThrow(
      /bibliothèque/,
    );
  });
});

describe("séance suggérée", () => {
  it("la rotation l'explique, l'historique signale un groupe travaillé récemment", async () => {
    // Dernière faite : A, le jour de référence → le lendemain, la rotation propose B (dos).
    const tomorrow = addDays(refDay, 1);
    const b = (await todaySuggestion(db.pool, tomorrow))!;
    expect(b.routineName).toBe("B — Tirage (essai)");
    expect(b.why).toBe("Prochaine séance : B — Tirage (essai), la suivante après A — Poussée (essai) (faite hier).");
    expect(b.primary).toEqual(["back"]);
    // Des tractions notées pendant la première séance A : le dos a servi avant-hier.
    expect(b.overlap).toBe("Déjà travaillé récemment : Dos (avant-hier, A — Poussée (essai)).");
    // Puis pendant la seconde : c'est la plus récente qui est dite.
    const second = (
      await db.pool.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE status = 'done' ORDER BY started_at DESC LIMIT 1`)
    ).rows[0]!.item_id;
    await addSet(db.pool, second, { exerciseId: pullups, amount: 7 }, "owner");
    expect((await todaySuggestion(db.pool, tomorrow))!.overlap).toBe("Déjà travaillé récemment : Dos (hier, A — Poussée (essai)).");
    // Au-delà de deux jours, plus rien à signaler.
    expect((await todaySuggestion(db.pool, addDays(refDay, 4)))!.overlap).toBeNull();
  });
});

describe("droits et événements", () => {
  it("noter une série, c'est déclarer ce qu'Alex a fait : interdit à une IA ; l'événement ne dit rien du contenu", async () => {
    await expect(
      runAction(db.pool, agent, "sport.set.add", { workoutId: first, exerciseId: bench, amount: 8, load: 60 }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const [s] = await listWorkoutSets(db.pool, first);
    await expect(runAction(db.pool, agent, "sport.set.update", { id: s!.id, set: { invalid: true } })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, agent, "sport.set.remove", { id: s!.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { id } = await runAction(db.pool, { kind: "owner" }, "sport.set.add", {
      workoutId: first,
      exerciseId: bench,
      amount: 6,
      load: 62.5,
    });
    expect(id).toBeTruthy();
    const events = (
      await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'sport.workout_changed' AND item_id = $1`, [first])
    ).rows;
    expect(events.length).toBeGreaterThan(5);
    expect(events.every((e) => JSON.stringify(e.payload) === '{"fields":["sets"]}')).toBe(true);
  });
});
