import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { addDays, startOfLocalDay, TIME_ZONE } from "../../lib/time";
import {
  exerciseLabel,
  LOAD_UNITS,
  supersetPartner,
  TARGET_UNIT_IDS,
  type ExerciseEquipment,
  type LoadUnit,
  type Muscle,
  type PrescribedExercise,
  type TargetUnit,
} from "./exercises";
import {
  exerciseSummary,
  explainSuggestion,
  recentMuscles,
  sessionsOf,
  type ExerciseSummary,
  type LoggedSet,
  type MuscleWork,
} from "./performance";
import { adviseLoad, explainAdvice, formatAdvice, type LoadAdvice } from "./progression";
import type { ReadinessLevel } from "./readiness";
import { rotationState } from "./workouts";
import type { RoutineSnapshot } from "./plan";

/**
 * Séries réellement faites pendant une séance de salle (plan unique 41).
 * Les performances (dernière fois, records, volume) se calculent dans
 * `performance.ts` sur ces lignes : rien n'est gardé à part, donc une
 * correction ou une invalidation se voit partout à la lecture suivante.
 */

export type WorkoutSet = LoggedSet & {
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
};

type SetRow = {
  id: string;
  workout_id: string;
  day: string;
  started_at: Date;
  exercise_id: string;
  exercise_position: number;
  set_number: number;
  target_unit: TargetUnit;
  amount: number;
  load: string | null;
  load_unit: LoadUnit;
  invalid: boolean;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primary_muscles: Muscle[];
  secondary_muscles: Muscle[];
};

const SELECT = `
  SELECT s.id, s.workout_id, (w.started_at AT TIME ZONE $1)::date::text AS day, w.started_at, s.exercise_id, s.exercise_position,
         s.set_number, s.target_unit, s.amount, s.load::text AS load, s.load_unit, (s.invalidated_at IS NOT NULL) AS invalid,
         e.name, e.variant, e.equipment, e.primary_muscles, e.secondary_muscles
    FROM sport_sets s
    JOIN workouts w ON w.item_id = s.workout_id
    JOIN items i ON i.id = w.item_id
    JOIN sport_exercises e ON e.id = s.exercise_id`;

function toSet(r: SetRow): WorkoutSet {
  return {
    id: r.id,
    workoutId: r.workout_id,
    day: r.day,
    startedAt: r.started_at,
    exerciseId: r.exercise_id,
    exercisePosition: r.exercise_position,
    setNumber: r.set_number,
    targetUnit: r.target_unit,
    amount: r.amount,
    load: r.load === null ? null : Number(r.load),
    loadUnit: r.load_unit,
    invalid: r.invalid,
    name: r.name,
    variant: r.variant,
    equipment: r.equipment,
    primaryMuscles: r.primary_muscles,
    secondaryMuscles: r.secondary_muscles,
  };
}

/** Les séries d'une séance, invalidées comprises (elles restent visibles), dans l'ordre. */
export async function listWorkoutSets(db: Queryable, workoutId: string): Promise<WorkoutSet[]> {
  if (!z.uuid().safeParse(workoutId).success) return [];
  return (
    await db.query<SetRow>(`${SELECT} WHERE s.workout_id = $2 ORDER BY s.exercise_position, s.set_number`, [TIME_ZONE, workoutId])
  ).rows.map(toSet);
}

/** Tout l'historique de ces exercices, sur les séances faites ou en cours et non retirées. */
export async function exerciseHistory(db: Queryable, exerciseIds: readonly string[]): Promise<Map<string, WorkoutSet[]>> {
  const map = new Map<string, WorkoutSet[]>();
  if (!exerciseIds.length) return map;
  const rows = (
    await db.query<SetRow>(
      `${SELECT} WHERE s.exercise_id = ANY($2::uuid[]) AND w.status IN ('done', 'pending') AND i.archived_at IS NULL
        ORDER BY w.started_at, s.set_number`,
      [TIME_ZONE, exerciseIds],
    )
  ).rows;
  for (const r of rows) map.set(r.exercise_id, [...(map.get(r.exercise_id) ?? []), toSet(r)]);
  return map;
}

export const setInputSchema = z.object({
  exerciseId: z.uuid(),
  targetUnit: z.enum(TARGET_UNIT_IDS).default("reps"),
  amount: z.number().int().min(0).max(100_000),
  load: z.number().min(0).max(1000).nullish(),
  loadUnit: z.enum(LOAD_UNITS).default("kg"),
});

/** Correction d'une série : ce qui a été fait, la charge, ou « ne pas compter ». */
export const setPatchSchema = z.object({
  targetUnit: z.enum(TARGET_UNIT_IDS).optional(),
  amount: z.number().int().min(0).max(100_000).optional(),
  load: z.number().min(0).max(1000).nullable().optional(),
  loadUnit: z.enum(LOAD_UNITS).optional(),
  invalid: z.boolean().optional(),
});

async function changed(db: Queryable, workoutId: string, actor: Actor): Promise<void> {
  await emitEvent(db, { type: "sport.workout_changed", actor, itemId: workoutId, payload: { fields: ["sets"] } });
}

/** Ajoute une série à la séance (après les autres séries du même exercice). */
export async function addSet(db: Queryable, workoutId: string, input: z.input<typeof setInputSchema>, actor: Actor): Promise<string> {
  if (!z.uuid().safeParse(workoutId).success) throw new AppError("NOT_FOUND", "séance introuvable");
  const data = setInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const workout = (
      await client.query<{ status: string }>(
        `SELECT w.status FROM workouts w JOIN items i ON i.id = w.item_id WHERE w.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF w`,
        [workoutId],
      )
    ).rows[0];
    if (!workout || (workout.status !== "done" && workout.status !== "pending")) throw new AppError("NOT_FOUND", "séance introuvable");
    const exercise = await client.query(`SELECT 1 FROM sport_exercises WHERE id = $1 AND archived_at IS NULL`, [data.exerciseId]);
    if (!exercise.rowCount) throw new AppError("INVALID_INPUT", "exercice absent de la bibliothèque");
    const place = (
      await client.query<{ position: number | null; next_position: number; next_set: number }>(
        `SELECT (SELECT min(exercise_position) FROM sport_sets WHERE workout_id = $1 AND exercise_id = $2) AS position,
                coalesce((SELECT max(exercise_position) FROM sport_sets WHERE workout_id = $1), 0) + 1 AS next_position,
                coalesce((SELECT max(set_number) FROM sport_sets WHERE workout_id = $1 AND exercise_id = $2), 0) + 1 AS next_set`,
        [workoutId, data.exerciseId],
      )
    ).rows[0]!;
    const position = place.position ?? place.next_position;
    if (position > 40) throw new AppError("CONFLICT", "quarante exercices au plus dans une séance");
    if (place.next_set > 50) throw new AppError("CONFLICT", "cinquante séries au plus par exercice");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO sport_sets (workout_id, exercise_id, exercise_position, set_number, target_unit, amount, load, load_unit)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [workoutId, data.exerciseId, position, place.next_set, data.targetUnit, data.amount, data.load ?? null, data.loadUnit],
      )
    ).rows[0]!.id;
    await changed(client, workoutId, actor);
    return id;
  });
}

export async function updateSet(db: Queryable, id: string, input: z.input<typeof setPatchSchema>, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "série introuvable");
  const patch = setPatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (patch.targetUnit !== undefined) set("target_unit", patch.targetUnit);
    if (patch.amount !== undefined) set("amount", patch.amount);
    if (patch.load !== undefined) set("load", patch.load);
    if (patch.loadUnit !== undefined) set("load_unit", patch.loadUnit);
    if (patch.invalid !== undefined)
      sets.push(patch.invalid ? "invalidated_at = coalesce(invalidated_at, now())" : "invalidated_at = NULL");
    if (!sets.length) return;
    const row = (
      await client.query<{ workout_id: string }>(`UPDATE sport_sets SET ${sets.join(", ")} WHERE id = $1 RETURNING workout_id`, params)
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "série introuvable");
    await changed(client, row.workout_id, actor);
  });
}

/** Retire une série saisie par erreur ; les suivantes du même exercice gardent un numéro continu. */
export async function removeSet(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "série introuvable");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ workout_id: string; exercise_id: string; set_number: number }>(
        `DELETE FROM sport_sets WHERE id = $1 RETURNING workout_id, exercise_id, set_number`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "série introuvable");
    // Une à une, dans l'ordre : la contrainte d'unicité refuse un décalage fait d'un seul UPDATE.
    const later = (
      await client.query<{ id: string }>(
        `SELECT id FROM sport_sets WHERE workout_id = $1 AND exercise_id = $2 AND set_number > $3 ORDER BY set_number`,
        [row.workout_id, row.exercise_id, row.set_number],
      )
    ).rows;
    for (const s of later) await client.query(`UPDATE sport_sets SET set_number = set_number - 1 WHERE id = $1`, [s.id]);
    await changed(client, row.workout_id, actor);
  });
}

/**
 * Les muscles des séances faites récemment : ceux des séries valides quand il
 * y en a (ce qui a vraiment été fait), sinon ceux de la séance type figée
 * (ce qui était prévu). Une séance sans l'un ni l'autre ne dit rien.
 */
export async function recentMuscleWork(db: Queryable, today: string, days = 2): Promise<MuscleWork[]> {
  const rows = (
    await db.query<{
      item_id: string;
      day: string;
      routine_snapshot: RoutineSnapshot | null;
      title: string;
      primary_muscles: Muscle[] | null;
      secondary_muscles: Muscle[] | null;
    }>(
      `SELECT w.item_id, (w.started_at AT TIME ZONE $1)::date::text AS day, w.routine_snapshot, i.title,
              (SELECT array_agg(DISTINCT m) FROM sport_sets s JOIN sport_exercises e ON e.id = s.exercise_id, unnest(e.primary_muscles) m
                WHERE s.workout_id = w.item_id AND s.invalidated_at IS NULL) AS primary_muscles,
              (SELECT array_agg(DISTINCT m) FROM sport_sets s JOIN sport_exercises e ON e.id = s.exercise_id, unnest(e.secondary_muscles) m
                WHERE s.workout_id = w.item_id AND s.invalidated_at IS NULL) AS secondary_muscles
         FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE w.status = 'done' AND i.archived_at IS NULL AND w.started_at >= $2 AND w.started_at < $3
        ORDER BY w.started_at`,
      [TIME_ZONE, startOfLocalDay(addDays(today, -days)), startOfLocalDay(addDays(today, 1))],
    )
  ).rows;
  return rows.flatMap((r) => {
    const name = r.routine_snapshot?.name ?? r.title;
    if (r.primary_muscles?.length) return [{ day: r.day, name, primary: r.primary_muscles, secondary: r.secondary_muscles ?? [] }];
    const planned = r.routine_snapshot?.exercises ?? [];
    if (!planned.length) return [];
    return [
      {
        day: r.day,
        name,
        primary: [...new Set(planned.flatMap((e) => e.primaryMuscles))],
        secondary: [...new Set(planned.flatMap((e) => e.secondaryMuscles))],
      },
    ];
  });
}

export type TodaySuggestion = {
  routineName: string;
  why: string;
  /** Les muscles principaux de la séance suggérée déjà travaillés ces deux derniers jours, ou null. */
  overlap: string | null;
  primary: Muscle[];
  secondary: Muscle[];
};

/**
 * La séance que la rotation propose aujourd'hui, expliquée : pourquoi elle
 * (la rotation et la dernière faite), et ce qui a déjà servi (l'historique).
 * Rien quand la séance du jour est faite, ou que la rotation est vide.
 */
export async function todaySuggestion(db: Queryable, today: string): Promise<TodaySuggestion | null> {
  const state = await rotationState(db, today);
  const plan = state.plan;
  if (plan.kind !== "planned" && plan.kind !== "next") return null;
  const last = (
    await db.query<{ name: string; day: string }>(
      `SELECT coalesce(w.routine_snapshot->>'name', r.name) AS name, (w.started_at AT TIME ZONE $1)::date::text AS day
         FROM workouts w JOIN items i ON i.id = w.item_id LEFT JOIN sport_routines r ON r.id = w.routine_id
        WHERE w.status = 'done' AND w.routine_id IS NOT NULL AND i.archived_at IS NULL
        ORDER BY w.started_at DESC LIMIT 1`,
      [TIME_ZONE],
    )
  ).rows[0];
  const primary = [...new Set(plan.routine.exercises.flatMap((e) => e.primaryMuscles))];
  const secondary = [...new Set(plan.routine.exercises.flatMap((e) => e.secondaryMuscles))].filter((m) => !primary.includes(m));
  const { why, overlap } = explainSuggestion({
    today,
    routineName: plan.routine.name,
    kind: plan.kind,
    lastDone: last ?? null,
    musclesOfRoutine: primary,
    recent: recentMuscles(await recentMuscleWork(db, today), today),
  });
  return { routineName: plan.routine.name, why, overlap, primary, secondary };
}

export type ExerciseBoard = {
  exerciseId: string;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  /** Ce que la séance type prévoyait (instantané), ou null pour un exercice ajouté pendant la séance. */
  planned: PrescribedExercise | null;
  sets: WorkoutSet[];
  summary: ExerciseSummary;
  /** L'exercice du modèle avec lequel celui-ci s'enchaîne en superset (le précédent ou le suivant) ; null sinon. */
  supersetWith: string | null;
  /** L'étoile d'Alex sur cet exercice (faux pour un exercice retiré de la bibliothèque). */
  starred: boolean;
  /** Le conseil de charge du jour (règle de `progression.ts`) ; null pour un exercice hors modèle. */
  advice: (LoadAdvice & { text: string; why: string }) | null;
};

export type WorkoutPerformance = {
  exercises: ExerciseBoard[];
  /** Muscles de la séance : ceux des séries valides, sinon ceux prévus ; `source` dit lesquels. */
  muscles: { primary: Muscle[]; secondary: Muscle[]; source: "sets" | "planned" | null };
};

/** Le nom de l'exercice lié en superset dans le modèle : le précédent si la ligne est marquée, sinon le suivant s'il l'est. */
function supersetName(planned: readonly PrescribedExercise[], exerciseId: string): string | null {
  const i = planned.findIndex((p) => p.exerciseId === exerciseId);
  if (i < 0) return null;
  const partner = supersetPartner(planned, i) ?? (supersetPartner(planned, i + 1) ? planned[i + 1]! : null);
  return partner ? exerciseLabel(partner) : null;
}

/** Le conseil de charge d'un exercice du modèle, d'après ses séances passées (sans celle en cours). */
function adviceFor(
  plan: PrescribedExercise,
  history: readonly LoggedSet[],
  workoutId: string,
  step: number | null,
  readiness: ReadinessLevel | null | undefined,
): ExerciseBoard["advice"] {
  const advice = adviseLoad({
    target: { sets: plan.sets, amount: plan.targetMax ?? plan.targetMin, load: plan.load, loadUnit: plan.loadUnit },
    history: sessionsOf(history)
      .filter((s) => s.workoutId !== workoutId)
      .map((s) => ({ day: s.day, sets: s.sets.map((x) => ({ amount: x.amount, load: x.load, loadUnit: x.loadUnit })) })),
    step,
    readiness,
  });
  return { ...advice, text: formatAdvice(advice), why: explainAdvice(advice) };
}

/** Le tableau des séries d'une séance : prévu, fait, la dernière fois et les records, exercice par exercice. */
export async function workoutPerformance(
  db: Queryable,
  workoutId: string,
  snapshot: RoutineSnapshot | null,
  options: { readiness?: ReadinessLevel | null } = {},
): Promise<WorkoutPerformance> {
  const sets = await listWorkoutSets(db, workoutId);
  const planned = snapshot?.exercises ?? [];
  const ids = [...new Set([...planned.map((p) => p.exerciseId), ...sets.map((s) => s.exerciseId)])];
  const history = await exerciseHistory(db, ids);
  const steps = new Map(
    (
      await db.query<{ id: string; load_step: string | null; starred: boolean }>(
        `SELECT id, load_step::text, starred AND archived_at IS NULL AS starred FROM sport_exercises WHERE id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows.map((r) => [r.id, { step: r.load_step === null ? null : Number(r.load_step), starred: r.starred }]),
  );
  const exercises = ids.map((exerciseId) => {
    const plan = planned.find((p) => p.exerciseId === exerciseId) ?? null;
    const own = sets.filter((s) => s.exerciseId === exerciseId);
    // Le nom d'aujourd'hui pour ce qui a été noté, celui du jour de la séance pour ce qui était prévu.
    const info = own[0] ?? plan!;
    return {
      exerciseId,
      name: info.name,
      variant: info.variant,
      equipment: info.equipment,
      planned: plan,
      supersetWith: supersetName(planned, exerciseId),
      sets: own,
      summary: exerciseSummary(history.get(exerciseId) ?? [], { beforeWorkout: workoutId }),
      starred: steps.get(exerciseId)?.starred ?? false,
      advice: plan
        ? adviceFor(plan, history.get(exerciseId) ?? [], workoutId, steps.get(exerciseId)?.step ?? null, options.readiness)
        : null,
    };
  });
  const valid = sets.filter((s) => !s.invalid);
  const from = valid.length ? valid : planned;
  const primary = [...new Set(from.flatMap((e) => e.primaryMuscles))];
  const secondary = [...new Set(from.flatMap((e) => e.secondaryMuscles))].filter((m) => !primary.includes(m));
  return { exercises, muscles: { primary, secondary, source: valid.length ? "sets" : planned.length ? "planned" : null } };
}
