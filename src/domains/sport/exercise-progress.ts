import { z } from "zod";
import type { Queryable } from "../../lib/db";
import type { ExerciseEquipment, LoadUnit, TargetUnit } from "./exercises";
import { sessionsOf } from "./performance";
import { adviseLoad, explainAdvice, formatAdvice, succeeded, workingLoad, type LoadAdvice, type ProgressionTarget } from "./progression";
import type { ReadinessLevel } from "./readiness";
import { exerciseHistory } from "./sets";

/**
 * Suivi d'un exercice (30/12/2026, maquette validée par Alex) : ses dernières séances, la charge de
 * travail de chacune, si tout a été réussi, et le conseil pour la prochaine fois. La cible vient de la
 * première séance type de la rotation qui contient l'exercice ; sans elle, pas de conseil.
 */
export type ExerciseSession = {
  workoutId: string;
  day: string;
  /** La charge de travail : la plus lourde des séries valides ; null sans charge. */
  load: number | null;
  loadUnit: LoadUnit;
  amounts: number[];
  unit: TargetUnit;
  /** Par rapport à la cible d'aujourd'hui ; null sans cible. */
  result: "done" | "almost" | null;
};

export type ExerciseProgress = {
  exercise: { id: string; name: string; variant: string | null; equipment: ExerciseEquipment; starred: boolean; loadStep: number | null };
  /** La séance type d'où vient la cible, et la cible. */
  routine: { id: string; name: string } | null;
  target: ProgressionTarget | null;
  /** Les dernières séances, de la plus ancienne à la plus récente. */
  sessions: ExerciseSession[];
  total: number;
  advice: (LoadAdvice & { text: string; why: string }) | null;
};

export const PROGRESS_SESSIONS = 8;

export async function exerciseProgress(
  db: Queryable,
  id: string,
  options: { readiness?: ReadinessLevel | null } = {},
): Promise<ExerciseProgress | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const exercise = (
    await db.query<{
      id: string;
      name: string;
      variant: string | null;
      equipment: ExerciseEquipment;
      starred: boolean;
      load_step: string | null;
    }>(`SELECT id, name, variant, equipment, starred, load_step::text FROM sport_exercises WHERE id = $1 AND archived_at IS NULL`, [id])
  ).rows[0];
  if (!exercise) return null;
  const planned = (
    await db.query<{
      routine_id: string;
      routine_name: string;
      sets: number;
      target_min: number | null;
      target_max: number | null;
      load: string | null;
      load_unit: LoadUnit;
    }>(
      `SELECT r.id AS routine_id, r.name AS routine_name, re.sets, re.target_min, re.target_max, re.load::text, re.load_unit
         FROM sport_routine_exercises re JOIN sport_routines r ON r.id = re.routine_id AND r.archived_at IS NULL
        WHERE re.exercise_id = $1 ORDER BY r.position, re.position LIMIT 1`,
      [id],
    )
  ).rows[0];
  const target: ProgressionTarget | null = planned
    ? {
        sets: planned.sets,
        amount: planned.target_max ?? planned.target_min,
        load: planned.load === null ? null : Number(planned.load),
        loadUnit: planned.load_unit,
      }
    : null;
  const all = sessionsOf((await exerciseHistory(db, [id])).get(id) ?? []);
  const past = all.map((s) => ({ day: s.day, sets: s.sets.map((x) => ({ amount: x.amount, load: x.load, loadUnit: x.loadUnit })) }));
  const loadStep = exercise.load_step === null ? null : Number(exercise.load_step);
  const advice = target ? adviseLoad({ target, history: past, step: loadStep, readiness: options.readiness }) : null;
  return {
    exercise: {
      id: exercise.id,
      name: exercise.name,
      variant: exercise.variant,
      equipment: exercise.equipment,
      starred: exercise.starred,
      loadStep,
    },
    routine: planned ? { id: planned.routine_id, name: planned.routine_name } : null,
    target,
    sessions: all.slice(-PROGRESS_SESSIONS).map((s, i, shown) => {
      const session = past[all.length - shown.length + i]!;
      return {
        workoutId: s.workoutId,
        day: s.day,
        load: workingLoad(session),
        loadUnit: s.sets.find((x) => x.load !== null && x.load > 0)?.loadUnit ?? s.sets[0]!.loadUnit,
        amounts: s.sets.map((x) => x.amount),
        unit: s.sets[0]!.targetUnit,
        result: target ? (succeeded(session, target) ? "done" : "almost") : null,
      };
    }),
    total: all.length,
    advice: advice ? { ...advice, text: formatAdvice(advice), why: explainAdvice(advice) } : null,
  };
}
