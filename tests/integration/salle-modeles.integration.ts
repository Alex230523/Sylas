import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/lib/time";
import { runAction } from "@/actions/run";
import {
  archiveExercise,
  setExerciseStar,
  archiveRoutine,
  createExercise,
  createRoutine,
  duplicateRoutine,
  listExercises,
  listRoutines,
  setRoutineExercises,
  updateExercise,
  updateRoutine,
} from "@/domains/sport/plan";
import { confirmWorkout, createManualWorkout, getWorkout, recordArrival, rotationState, updateWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 40 : bibliothèque d'exercices, séances types détaillées,
 * instantané sur chaque séance faite. Données FICTIVES.
 */
let db: TestDatabase;
// Jour de référence : hier. Une séance « du jour à 6 h 30 » ne peut pas être dans le futur, et le
// domaine la refuserait si le test tournait entre minuit et l'heure dite.
const refDay = addDays(localDate(), -1);
const yesterday = addDays(refDay, -1);
const agent = { kind: "agent", agentId: "assistant" } as const;

let bench: string;
let pullups: string;
let plank: string;
let routineA: string;
let routineB: string;

beforeAll(async () => {
  db = await createTestDatabase("salle_modeles");
});

afterAll(async () => {
  await db?.drop();
});

describe("bibliothèque d'exercices", () => {
  it("nom, variante, équipement, muscles ; un doublon est refusé, une autre variante non", async () => {
    bench = await createExercise(
      db.pool,
      { name: "Développé couché", equipment: "barbell", primaryMuscles: ["chest"], secondaryMuscles: ["triceps", "shoulders"] },
      "owner",
    );
    await expect(createExercise(db.pool, { name: "développé couché", primaryMuscles: ["chest"] }, "owner")).rejects.toThrow(
      /déjà dans la bibliothèque/,
    );
    const close = await createExercise(
      db.pool,
      { name: "Développé couché", variant: "prise serrée", equipment: "barbell", primaryMuscles: ["triceps"] },
      "owner",
    );
    pullups = await createExercise(
      db.pool,
      { name: "Tractions", primaryMuscles: ["back"], secondaryMuscles: ["biceps"], instructions: "Descendre bras tendus." },
      "owner",
    );
    plank = await createExercise(db.pool, { name: "Gainage", primaryMuscles: ["abs"] }, "owner");
    const library = await listExercises(db.pool);
    expect(library.map((e) => [e.name, e.variant])).toEqual([
      ["Développé couché", null],
      ["Développé couché", "prise serrée"],
      ["Gainage", null],
      ["Tractions", null],
    ]);
    expect(library.find((e) => e.id === pullups)).toMatchObject({ equipment: "bodyweight", secondaryMuscles: ["biceps"], usedBy: 0 });
    await archiveExercise(db.pool, close, "owner");
    expect((await listExercises(db.pool)).some((e) => e.id === close)).toBe(false);
  });

  it("étoile : l'exercice passe en premier ; la retirer rend l'ordre ; un agent ne la pose pas seul", async () => {
    expect((await listExercises(db.pool)).every((e) => !e.starred)).toBe(true);
    await setExerciseStar(db.pool, pullups, true, "owner");
    // Deux fois de suite : une seule écriture.
    await setExerciseStar(db.pool, pullups, true, "owner");
    let library = await listExercises(db.pool);
    expect(library[0]).toMatchObject({ id: pullups, starred: true });
    expect(library.slice(1).map((e) => e.name)).toEqual(["Développé couché", "Gainage"]);
    const stars = (await db.pool.query(`SELECT payload FROM events WHERE type = 'sport.plan_changed' AND payload->>'verb' = 'starred'`))
      .rows;
    expect(stars).toEqual([{ payload: { what: "exercise", verb: "starred" } }]);

    await runAction(db.pool, { kind: "owner" }, "sport.exercise.star", { id: pullups, starred: false });
    library = await listExercises(db.pool);
    expect(library.map((e) => e.name)).toEqual(["Développé couché", "Gainage", "Tractions"]);
    await expect(setExerciseStar(db.pool, "00000000-0000-4000-8000-000000000000", true, "owner")).rejects.toThrow(/introuvable/);
    await expect(runAction(db.pool, agent, "sport.exercise.star", { id: pullups, starred: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect((await listExercises(db.pool)).find((e) => e.id === pullups)!.starred).toBe(false);
  });

  it("palier de progression : vide par défaut, gardé à la modification, refusé s'il est nul ou négatif", async () => {
    const before = (await listExercises(db.pool)).find((e) => e.id === pullups)!;
    expect(before.loadStep).toBeNull();
    const same = { name: before.name, primaryMuscles: before.primaryMuscles, secondaryMuscles: before.secondaryMuscles };
    await updateExercise(db.pool, pullups, { ...same, loadStep: 1.25 }, "owner");
    expect((await listExercises(db.pool)).find((e) => e.id === pullups)!.loadStep).toBe(1.25);
    await expect(updateExercise(db.pool, pullups, { ...same, loadStep: 0 }, "owner")).rejects.toThrow();
    await updateExercise(db.pool, pullups, { ...same, instructions: before.instructions }, "owner");
    expect((await listExercises(db.pool)).find((e) => e.id === pullups)!).toMatchObject({
      loadStep: null,
      instructions: before.instructions,
    });
  });
});

describe("séances types détaillées", () => {
  it("séries, cible, charge (kg ou lb), lest au poids du corps, repos, consignes, dans l'ordre", async () => {
    routineA = (await createRoutine(db.pool, { name: "A — Poussée (essai)", content: "Échauffement libre" }, "owner")).id;
    routineB = (await createRoutine(db.pool, { name: "B — Tirage (essai)" }, "owner")).id;
    await setRoutineExercises(
      db.pool,
      routineA,
      {
        exercises: [
          {
            exerciseId: bench,
            sets: 4,
            targetMin: 8,
            targetMax: 10,
            load: 62.5,
            loadUnit: "kg",
            restSeconds: 120,
            instructions: "Omoplates serrées",
          },
          { exerciseId: plank, sets: 3, targetUnit: "seconds", targetMin: 45, restSeconds: 60 },
        ],
      },
      "owner",
    );
    await setRoutineExercises(
      db.pool,
      routineB,
      { exercises: [{ exerciseId: pullups, sets: 5, targetMin: 5, load: 10, loadUnit: "lb", restSeconds: 150 }] },
      "owner",
    );
    const [a, b] = await listRoutines(db.pool);
    expect(a!.exercises.map((e) => [e.name, e.sets, e.targetUnit, e.targetMin, e.targetMax, e.load, e.loadUnit, e.restSeconds])).toEqual([
      ["Développé couché", 4, "reps", 8, 10, 62.5, "kg", 120],
      ["Gainage", 3, "seconds", 45, null, null, "kg", 60],
    ]);
    expect(a!.exercises[0]).toMatchObject({ instructions: "Omoplates serrées", primaryMuscles: ["chest"], equipment: "barbell" });
    // Poids du corps, lest de 10 livres : la charge reste dans son unité.
    expect(b!.exercises[0]).toMatchObject({ equipment: "bodyweight", load: 10, loadUnit: "lb" });
    expect((await listExercises(db.pool)).find((e) => e.id === bench)!.usedBy).toBe(1);
  });

  it("un exercice encore dans une séance type ne quitte pas la bibliothèque ; un exercice retiré n'entre plus dans une séance", async () => {
    await expect(archiveExercise(db.pool, bench, "owner")).rejects.toThrow(/encore dans la séance A — Poussée/);
    const spare = await createExercise(db.pool, { name: "Pompes", primaryMuscles: ["chest"] }, "owner");
    await archiveExercise(db.pool, spare, "owner");
    await expect(setRoutineExercises(db.pool, routineB, { exercises: [{ exerciseId: spare, sets: 3 }] }, "owner")).rejects.toThrow(
      /plus dans la bibliothèque/,
    );
    await expect(
      setRoutineExercises(db.pool, routineB, { exercises: [{ exerciseId: pullups, sets: 3, targetMin: 12, targetMax: 8 }] }, "owner"),
    ).rejects.toThrow();
    // Le refus n'a rien effacé.
    expect((await listRoutines(db.pool))[1]!.exercises).toHaveLength(1);
  });

  it("dupliquer : une copie en fin de rotation, exercices compris, indépendante du modèle d'origine", async () => {
    const copy = await duplicateRoutine(db.pool, routineA, "owner");
    expect(copy).toMatchObject({ name: "A — Poussée (essai) (copie)", content: "Échauffement libre", position: 3 });
    expect(copy.exercises.map((e) => e.name)).toEqual(["Développé couché", "Gainage"]);
    await setRoutineExercises(db.pool, copy.id, { exercises: [{ exerciseId: bench, sets: 5, targetMin: 5, load: 70 }] }, "owner");
    expect((await listRoutines(db.pool)).find((r) => r.id === routineA)!.exercises).toHaveLength(2);
    await archiveRoutine(db.pool, copy.id, "owner");
    expect((await listRoutines(db.pool)).map((r) => r.id)).toEqual([routineA, routineB]);
  });
});

describe("modèle et séance faite", () => {
  it("la séance faite garde l'instantané : renommer, modifier ou retirer le modèle ne réécrit pas l'historique", async () => {
    const done = await createManualWorkout(
      db.pool,
      { sport: "strength", day: yesterday, time: "18:00", durationMinutes: 60, routineId: routineA },
      "owner",
    );
    const before = (await getWorkout(db.pool, done))!;
    expect(before.routineSnapshot).toMatchObject({ routineId: routineA, name: "A — Poussée (essai)", light: false });
    expect(before.routineSnapshot!.exercises.map((e) => [e.name, e.sets, e.load])).toEqual([
      ["Développé couché", 4, 62.5],
      ["Gainage", 3, null],
    ]);
    const title = before.title;

    // Plus tard : le modèle change, l'exercice est renommé.
    await updateRoutine(db.pool, routineA, { name: "A — Poussée lourde (essai)", content: null }, "owner");
    await setRoutineExercises(db.pool, routineA, { exercises: [{ exerciseId: bench, sets: 5, targetMin: 5, load: 70 }] }, "owner");
    await updateExercise(db.pool, bench, { name: "Développé couché barre", equipment: "barbell", primaryMuscles: ["chest"] }, "owner");

    const after = (await getWorkout(db.pool, done))!;
    expect(after.routineSnapshot).toEqual(before.routineSnapshot);
    expect(after.routineName).toBe("A — Poussée (essai)");
    expect(after.title).toBe(title);
    // Le modèle, lui, a bien changé.
    expect((await listRoutines(db.pool))[0]!.exercises.map((e) => [e.name, e.sets])).toEqual([["Développé couché barre", 5]]);

    // Un geste sans rapport avec la séance type (ressenti) ne reprend pas le modèle.
    await updateWorkout(db.pool, done, { feeling: 4 }, "owner");
    expect((await getWorkout(db.pool, done))!.routineSnapshot).toEqual(before.routineSnapshot);
    // La version allégée se note sur l'instantané, sans relire le modèle.
    await updateWorkout(db.pool, done, { light: true }, "owner");
    expect((await getWorkout(db.pool, done))!.routineSnapshot).toEqual({ ...before.routineSnapshot, light: true });
  });

  it("rattacher une séance à une séance type reprend le modèle actuel ; la détacher efface l'instantané", async () => {
    const done = await createManualWorkout(db.pool, { sport: "strength", day: yesterday, time: "07:00", durationMinutes: 45 }, "owner");
    expect((await getWorkout(db.pool, done))!.routineSnapshot).toBeNull();
    await updateWorkout(db.pool, done, { routineId: routineB }, "owner");
    expect((await getWorkout(db.pool, done))!.routineSnapshot).toMatchObject({
      name: "B — Tirage (essai)",
      exercises: [{ name: "Tractions", loadUnit: "lb" }],
    });
    await updateWorkout(db.pool, done, { routineId: null }, "owner");
    expect((await getWorkout(db.pool, done))!.routineSnapshot).toBeNull();
  });

  it("une arrivée à la salle reste un modèle vivant jusqu'à la confirmation, puis se fige", async () => {
    const arrival = new Date(Date.now() - 2 * 3_600_000);
    const { workout } = await recordArrival(db.pool, { lieu: "Salle Exemple" }, "owner", { now: arrival });
    expect(workout.status).toBe("pending");
    expect(workout.routineSnapshot).toBeNull();
    const confirmed = await confirmWorkout(db.pool, workout.id, { durationMinutes: 55 }, "owner");
    expect(confirmed.routineSnapshot).toMatchObject({ routineId: confirmed.routineId });
    expect(confirmed.routineSnapshot!.exercises.length).toBeGreaterThan(0);
  });

  it("une séance type retirée garde son nom et ses exercices sur les séances faites ; la rotation continue", async () => {
    const done = await createManualWorkout(
      db.pool,
      { sport: "strength", day: refDay, time: "06:30", durationMinutes: 50, routineId: routineB },
      "owner",
    );
    const before = (await getWorkout(db.pool, done))!.routineSnapshot;
    const extra = await createRoutine(db.pool, { name: "C — Jambes (essai)" }, "owner");
    await archiveRoutine(db.pool, routineB, "owner");
    expect((await getWorkout(db.pool, done))!.routineSnapshot).toEqual(before);
    expect((await getWorkout(db.pool, done))!.routineName).toBe("B — Tirage (essai)");
    const state = await rotationState(db.pool, addDays(refDay, 1));
    expect(state.routines.map((r) => r.id)).toEqual([routineA, extra.id]);
  });
});

describe("droits et événements", () => {
  it("une IA prépare la bibliothèque et duplique ; retirer un exercice attend Alex ; les événements ne disent rien du contenu", async () => {
    const { id } = await runAction(db.pool, agent, "sport.exercise.create", {
      name: "Rowing haltère (essai)",
      equipment: "dumbbell",
      primaryMuscles: ["back"],
    });
    await runAction(db.pool, agent, "sport.exercise.update", {
      id,
      exercise: { name: "Rowing haltère (essai)", variant: "un bras", equipment: "dumbbell", primaryMuscles: ["back"] },
    });
    await runAction(db.pool, agent, "sport.routine.duplicate", { id: routineA });
    await runAction(db.pool, agent, "sport.routine.exercises", {
      id: routineA,
      exercises: [{ exerciseId: id, sets: 3, targetMin: 10, load: 22, loadUnit: "kg" }],
    });
    await expect(runAction(db.pool, agent, "sport.exercise.archive", { id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const events = (await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'sport.plan_changed'`)).rows;
    expect(events.length).toBeGreaterThan(5);
    expect(JSON.stringify(events)).not.toMatch(/Rowing|Poussée|Tractions|22/);
  });

  it("superset : une ligne s'enchaîne avec la précédente ; la première ne peut pas ; la copie et l'instantané le gardent", async () => {
    const circuit = await createRoutine(db.pool, { name: "C — Circuit (essai)" }, "owner");
    const library = await listExercises(db.pool);
    const [first, second] = [library[0]!.id, library[1]!.id];
    await setRoutineExercises(
      db.pool,
      circuit.id,
      {
        exercises: [
          // Cochée sur la première ligne : sans précédent, elle est ignorée.
          { exerciseId: first, sets: 3, supersetWithPrevious: true },
          { exerciseId: second, sets: 3, supersetWithPrevious: true },
          { exerciseId: first, sets: 2 },
        ],
      },
      "owner",
    );
    const saved = (await listRoutines(db.pool)).find((r) => r.id === circuit.id)!;
    expect(saved.exercises.map((e) => e.supersetWithPrevious)).toEqual([false, true, false]);
    const copy = await duplicateRoutine(db.pool, circuit.id, "owner");
    expect(copy.exercises.map((e) => e.supersetWithPrevious)).toEqual([false, true, false]);
    // Par l'action aussi, et la case absente vaut « non ».
    await runAction(db.pool, { kind: "owner" }, "sport.routine.exercises", {
      id: copy.id,
      exercises: [
        { exerciseId: first, sets: 1 },
        { exerciseId: second, sets: 1 },
      ],
    });
    expect((await listRoutines(db.pool)).find((r) => r.id === copy.id)!.exercises.map((e) => e.supersetWithPrevious)).toEqual([
      false,
      false,
    ]);
    await archiveRoutine(db.pool, copy.id, "owner");
    await archiveRoutine(db.pool, circuit.id, "owner");
  });
});
