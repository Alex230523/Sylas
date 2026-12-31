import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, localDate } from "../../lib/time";
import {
  EQUIPMENT_IDS,
  LOAD_UNITS,
  MUSCLE_IDS,
  TARGET_UNIT_IDS,
  type ExerciseEquipment,
  type LoadUnit,
  type Muscle,
  type PrescribedExercise,
  type TargetUnit,
} from "./exercises";

/**
 * Plan d'entraînement : réglages (jours d'entraînement, forme du jour), la
 * rotation des séances de salle et les compétences de calisthenics. Depuis le
 * plan unique 40 : la bibliothèque d'exercices, le détail de chaque séance
 * type (le modèle) et l'instantané gardé sur chaque séance faite.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

// ── Réglages ───────────────────────────────────────────────────────────

export type SportSettings = {
  trainingWeekdays: number[];
  readinessEnabled: boolean;
  /** Plan unique 44 : proposer une semaine d'entraînement (coupé par défaut). */
  coachEnabled: boolean;
  /** 29/12/2026 : un objectif de course se lit d'abord en allure par km (« pace ») ou en temps total (« total »). */
  timeDisplay: TimeDisplay;
};

export const TIME_DISPLAYS = ["pace", "total"] as const;
export type TimeDisplay = (typeof TIME_DISPLAYS)[number];

export const sportSettingsSchema = z.object({
  trainingWeekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  readinessEnabled: z.boolean().optional(),
  coachEnabled: z.boolean().optional(),
  timeDisplay: z.enum(TIME_DISPLAYS).optional(),
});

export async function getSportSettings(db: Queryable): Promise<SportSettings> {
  const row = (
    await db.query<{ training_weekdays: number[]; readiness_enabled: boolean; coach_enabled: boolean; time_display: TimeDisplay }>(
      `SELECT training_weekdays, readiness_enabled, coach_enabled, time_display FROM sport_settings`,
    )
  ).rows[0];
  return {
    trainingWeekdays: row?.training_weekdays ?? [],
    readinessEnabled: row?.readiness_enabled ?? true,
    coachEnabled: row?.coach_enabled ?? false,
    timeDisplay: row?.time_display ?? "pace",
  };
}

export async function updateSportSettings(
  db: Queryable,
  input: z.input<typeof sportSettingsSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<SportSettings> {
  const data = sportSettingsSchema.parse(input);
  return withTransaction(db, async (client) => {
    const current = await getSportSettings(client);
    const next: SportSettings = {
      trainingWeekdays: data.trainingWeekdays ? [...new Set(data.trainingWeekdays)].sort((a, b) => a - b) : current.trainingWeekdays,
      readinessEnabled: data.readinessEnabled ?? current.readinessEnabled,
      coachEnabled: data.coachEnabled ?? current.coachEnabled,
      timeDisplay: data.timeDisplay ?? current.timeDisplay,
    };
    await client.query(`UPDATE sport_settings SET training_weekdays = $1, readiness_enabled = $2, coach_enabled = $3, time_display = $4`, [
      next.trainingWeekdays,
      next.readinessEnabled,
      next.coachEnabled,
      next.timeDisplay,
    ]);
    await audit(client, { actor, action: "sport.settings_changed", details: { ...next }, ...meta });
    return next;
  });
}

// ── Rotation ───────────────────────────────────────────────────────────

export type Routine = {
  id: string;
  position: number;
  name: string;
  content: string | null;
  lightContent: string | null;
  /** Plan unique 40 : les exercices du modèle, dans l'ordre (vide pour une séance type encore en texte libre). */
  exercises: PrescribedExercise[];
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const routineInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  content: optionalText(4000),
  lightContent: optionalText(2000),
});

export async function listRoutines(db: Queryable): Promise<Routine[]> {
  const rows = (
    await db.query<{ id: string; position: number; name: string; content: string | null; light_content: string | null }>(
      `SELECT id, position, name, content, light_content FROM sport_routines WHERE archived_at IS NULL ORDER BY position, created_at`,
    )
  ).rows;
  const exercises = await routineExercises(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({
    id: r.id,
    position: r.position,
    name: r.name,
    content: r.content,
    lightContent: r.light_content,
    exercises: exercises.get(r.id) ?? [],
  }));
}

export async function createRoutine(db: Queryable, input: z.input<typeof routineInputSchema>, actor: Actor): Promise<Routine> {
  const data = routineInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const count = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM sport_routines WHERE archived_at IS NULL`)).rows[0]!.n;
    if (count >= 12) throw new AppError("CONFLICT", "douze séances au plus dans la rotation");
    const position = (
      await client.query<{ p: number }>(`SELECT coalesce(max(position), 0) + 1 AS p FROM sport_routines WHERE archived_at IS NULL`)
    ).rows[0]!.p;
    const row = (
      await client.query<{ id: string }>(
        `INSERT INTO sport_routines (position, name, content, light_content) VALUES ($1, $2, $3, $4) RETURNING id`,
        [Math.min(position, 50), data.name, data.content, data.lightContent],
      )
    ).rows[0]!;
    await audit(client, { actor, action: "sport.routine_created", target: row.id });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "routine", verb: "created" } });
    return { id: row.id, position, name: data.name, content: data.content, lightContent: data.lightContent, exercises: [] };
  });
}

export async function updateRoutine(db: Queryable, id: string, input: z.input<typeof routineInputSchema>, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "séance introuvable");
  const data = routineInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE sport_routines SET name = $2, content = $3, light_content = $4 WHERE id = $1 AND archived_at IS NULL`,
      [id, data.name, data.content, data.lightContent],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "séance introuvable");
    await audit(client, { actor, action: "sport.routine_updated", target: id });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "routine", verb: "updated" } });
  });
}

/** Retire une séance de la rotation (les séances déjà faites gardent leur nom). */
export async function archiveRoutine(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "séance introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE sport_routines SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "séance introuvable");
    await audit(client, { actor, action: "sport.routine_archived", target: id });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "routine", verb: "archived" } });
  });
}

/** Monte ou descend une séance d'un cran dans la rotation (échange avec sa voisine). */
export async function moveRoutine(db: Queryable, id: string, direction: "up" | "down", actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const routines = await listRoutines(client);
    const index = routines.findIndex((r) => r.id === id);
    if (index < 0) throw new AppError("NOT_FOUND", "séance introuvable");
    const other = routines[direction === "up" ? index - 1 : index + 1];
    if (!other) return;
    // Positions renumérotées 1, 2, 3… puis échangées : pas d'égalité possible.
    const order = routines.map((r) => r.id);
    order[index] = other.id;
    order[routines.indexOf(other)] = id;
    for (const [i, routineId] of order.entries()) {
      await client.query(`UPDATE sport_routines SET position = $2 WHERE id = $1`, [routineId, i + 1]);
    }
    await audit(client, { actor, action: "sport.routine_moved", target: id, details: { direction } });
  });
}

// ── Compétences de calisthenics ────────────────────────────────────────

export type Skill = {
  id: string;
  name: string;
  steps: string[];
  currentStep: number;
  notes: string | null;
  /** Date à laquelle chaque étape a été franchie (indice → AAAA-MM-JJ). */
  reached: Record<number, string>;
};

export const skillInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Étapes dans l'ordre, une par ligne (« Tuck », « Advanced tuck », « Straddle », « Full »). */
  steps: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(20)
    .or(
      z
        .string()
        .max(2000)
        .transform((text) =>
          text
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        )
        .pipe(z.array(z.string().max(80)).min(1).max(20)),
    ),
  notes: optionalText(2000),
});

export async function listSkills(db: Queryable): Promise<Skill[]> {
  const rows = (
    await db.query<{
      id: string;
      name: string;
      steps: string[];
      current_step: number;
      notes: string | null;
      reached: Record<string, string> | null;
    }>(
      `SELECT s.id, s.name, s.steps, s.current_step, s.notes,
              (SELECT jsonb_object_agg(st.step, st.reached_on) FROM sport_skill_steps st WHERE st.skill_id = s.id) AS reached
         FROM sport_skills s WHERE s.archived_at IS NULL ORDER BY s.position, s.created_at`,
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    steps: r.steps,
    currentStep: r.current_step,
    notes: r.notes,
    reached: Object.fromEntries(Object.entries(r.reached ?? {}).map(([k, v]) => [Number(k), v])),
  }));
}

export async function createSkill(db: Queryable, input: z.input<typeof skillInputSchema>, actor: Actor): Promise<string> {
  const data = skillInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ id: string }>(
        `INSERT INTO sport_skills (name, steps, notes, position)
         VALUES ($1, $2, $3, (SELECT coalesce(max(position), 0) + 1 FROM sport_skills)) RETURNING id`,
        [data.name, data.steps, data.notes],
      )
    ).rows[0]!;
    await audit(client, { actor, action: "sport.skill_created", target: row.id });
    return row.id;
  });
}

export async function updateSkill(db: Queryable, id: string, input: z.input<typeof skillInputSchema>, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "compétence introuvable");
  const data = skillInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    // Moins d'étapes qu'avant : l'étape maîtrisée redescend à la dernière qui existe encore.
    const result = await client.query(
      `UPDATE sport_skills SET name = $2, steps = $3, notes = $4, current_step = least(current_step, $5)
        WHERE id = $1 AND archived_at IS NULL`,
      [id, data.name, data.steps, data.notes, data.steps.length - 1],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "compétence introuvable");
    await client.query(`DELETE FROM sport_skill_steps WHERE skill_id = $1 AND step >= $2`, [id, data.steps.length]);
    await audit(client, { actor, action: "sport.skill_updated", target: id });
  });
}

export const skillStepSchema = z.object({
  /** Dernière étape maîtrisée (-1 : aucune). */
  step: z.number().int().min(-1).max(19),
  on: z.string().refine(isLocalDate, "date invalide").nullish(),
});

/** Fixe l'étape maîtrisée ; une étape franchie est datée (aujourd'hui par défaut). */
export async function setSkillStep(db: Queryable, id: string, input: z.input<typeof skillStepSchema>, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "compétence introuvable");
  const data = skillStepSchema.parse(input);
  await withTransaction(db, async (client) => {
    const skill = (
      await client.query<{ current_step: number; steps: string[] }>(
        `SELECT current_step, steps FROM sport_skills WHERE id = $1 AND archived_at IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!skill) throw new AppError("NOT_FOUND", "compétence introuvable");
    if (data.step >= skill.steps.length) throw new AppError("INVALID_INPUT", "cette étape n'existe pas");
    await client.query(`UPDATE sport_skills SET current_step = $2 WHERE id = $1`, [id, data.step]);
    if (data.step > skill.current_step) {
      const on = data.on ?? localDate();
      for (let step = skill.current_step + 1; step <= data.step; step++) {
        await client.query(
          `INSERT INTO sport_skill_steps (skill_id, step, reached_on) VALUES ($1, $2, $3)
           ON CONFLICT (skill_id, step) DO UPDATE SET reached_on = EXCLUDED.reached_on`,
          [id, step, on],
        );
      }
      await emitEvent(client, {
        type: "sport.skill_progressed",
        actor,
        payload: { step: data.step + 1, steps: skill.steps.length, skillId: id },
      });
    } else {
      await client.query(`DELETE FROM sport_skill_steps WHERE skill_id = $1 AND step > $2`, [id, data.step]);
    }
  });
}

export async function archiveSkill(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "compétence introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE sport_skills SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "compétence introuvable");
    await audit(client, { actor, action: "sport.skill_archived", target: id });
  });
}

// ── Bibliothèque d'exercices et détail des séances types (plan unique 40) ──

export type Exercise = {
  id: string;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
  instructions: string | null;
  /** L'étoile d'Alex : un exercice qu'il connaît, proposé avant les autres. */
  starred: boolean;
  /** De combien monter la charge après deux séances réussies ; null : le palier habituel. */
  loadStep: number | null;
  /** Nombre de séances types de la rotation qui l'utilisent. */
  usedBy: number;
};

export const exerciseInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    variant: optionalText(80),
    equipment: z.enum(EQUIPMENT_IDS).default("bodyweight"),
    primaryMuscles: z.array(z.enum(MUSCLE_IDS)).min(1, "au moins un muscle principal").max(6),
    secondaryMuscles: z.array(z.enum(MUSCLE_IDS)).max(10).default([]),
    instructions: optionalText(1000),
    /** Palier de progression, dans l'unité de la charge ; absent : le palier habituel. */
    loadStep: z.number().positive().max(100).nullish(),
  })
  .refine((e) => !e.secondaryMuscles.some((m) => e.primaryMuscles.includes(m)), {
    message: "un muscle est principal ou secondaire, pas les deux",
    path: ["secondaryMuscles"],
  });

type ExerciseRow = {
  id: string;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primary_muscles: Muscle[];
  secondary_muscles: Muscle[];
  instructions: string | null;
  starred: boolean;
  load_step: string | null;
  used_by: number;
};

export async function listExercises(db: Queryable): Promise<Exercise[]> {
  return (
    await db.query<ExerciseRow>(
      `SELECT e.id, e.name, e.variant, e.equipment, e.primary_muscles, e.secondary_muscles, e.instructions, e.starred, e.load_step::text,
              (SELECT count(DISTINCT re.routine_id)::int FROM sport_routine_exercises re
                 JOIN sport_routines r ON r.id = re.routine_id AND r.archived_at IS NULL
                WHERE re.exercise_id = e.id) AS used_by
         FROM sport_exercises e WHERE e.archived_at IS NULL
        ORDER BY e.starred DESC, lower(e.name), lower(coalesce(e.variant, ''))`,
    )
  ).rows.map((r) => ({
    id: r.id,
    name: r.name,
    variant: r.variant,
    equipment: r.equipment,
    primaryMuscles: r.primary_muscles,
    secondaryMuscles: r.secondary_muscles,
    instructions: r.instructions,
    starred: r.starred,
    loadStep: r.load_step === null ? null : Number(r.load_step),
    usedBy: r.used_by,
  }));
}

/** Postgres refuse le doublon (nom et variante) : on le dit en français plutôt qu'en code d'erreur. */
function duplicateName(error: unknown): never {
  if ((error as { code?: string }).code === "23505")
    throw new AppError("CONFLICT", "cet exercice (et cette variante) est déjà dans la bibliothèque");
  throw error;
}

export async function createExercise(db: Queryable, input: z.input<typeof exerciseInputSchema>, actor: Actor): Promise<string> {
  const data = exerciseInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const id = (
      await client
        .query<{ id: string }>(
          `INSERT INTO sport_exercises (name, variant, equipment, primary_muscles, secondary_muscles, instructions, load_step)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [data.name, data.variant, data.equipment, data.primaryMuscles, data.secondaryMuscles, data.instructions, data.loadStep ?? null],
        )
        .catch(duplicateName)
    ).rows[0]!.id;
    await audit(client, { actor, action: "sport.exercise_created", target: id });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "exercise", verb: "created" } });
    return id;
  });
}

/** Modifie un exercice de la bibliothèque. Les séances déjà faites gardent ce qu'il était (instantané). */
export async function updateExercise(db: Queryable, id: string, input: z.input<typeof exerciseInputSchema>, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "exercice introuvable");
  const data = exerciseInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = await client
      .query(
        `UPDATE sport_exercises SET name = $2, variant = $3, equipment = $4, primary_muscles = $5, secondary_muscles = $6, instructions = $7,
                load_step = $8
          WHERE id = $1 AND archived_at IS NULL`,
        [id, data.name, data.variant, data.equipment, data.primaryMuscles, data.secondaryMuscles, data.instructions, data.loadStep ?? null],
      )
      .catch(duplicateName);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "exercice introuvable");
    await audit(client, { actor, action: "sport.exercise_updated", target: id });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "exercise", verb: "updated" } });
  });
}

/** Pose ou retire l'étoile d'un exercice. Elle ne change ni les séances types ni les séries faites. */
export async function setExerciseStar(db: Queryable, id: string, starred: boolean, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "exercice introuvable");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ starred: boolean }>(`SELECT starred FROM sport_exercises WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id])
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "exercice introuvable");
    if (row.starred === starred) return;
    await client.query(`UPDATE sport_exercises SET starred = $2 WHERE id = $1`, [id, starred]);
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "exercise", verb: starred ? "starred" : "unstarred" } });
  });
}

/** Retire un exercice de la bibliothèque, s'il n'est plus dans aucune séance type de la rotation. */
export async function archiveExercise(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "exercice introuvable");
  await withTransaction(db, async (client) => {
    const used = (
      await client.query<{ name: string }>(
        `SELECT DISTINCT r.name FROM sport_routine_exercises re JOIN sport_routines r ON r.id = re.routine_id
          WHERE re.exercise_id = $1 AND r.archived_at IS NULL ORDER BY r.name`,
        [id],
      )
    ).rows.map((r) => r.name);
    if (used.length)
      throw new AppError("CONFLICT", `encore dans ${used.length > 1 ? "les séances" : "la séance"} ${used.join(", ")} : retire-le d'abord`);
    const result = await client.query(`UPDATE sport_exercises SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "exercice introuvable");
    await audit(client, { actor, action: "sport.exercise_archived", target: id });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "exercise", verb: "archived" } });
  });
}

export const prescriptionInputSchema = z
  .object({
    exerciseId: z.uuid(),
    sets: z.number().int().min(1).max(20),
    targetUnit: z.enum(TARGET_UNIT_IDS).default("reps"),
    targetMin: z.number().int().min(1).max(10_000).nullish(),
    targetMax: z.number().int().min(1).max(10_000).nullish(),
    load: z.number().min(0).max(1000).nullish(),
    loadUnit: z.enum(LOAD_UNITS).default("kg"),
    restSeconds: z.number().int().min(0).max(1800).nullish(),
    instructions: optionalText(500),
    /** En superset avec la ligne précédente ; ignoré sur la première ligne. */
    supersetWithPrevious: z.boolean().default(false),
  })
  .refine((p) => p.targetMax == null || p.targetMin == null || p.targetMax >= p.targetMin, {
    message: "la cible haute est sous la cible basse",
    path: ["targetMax"],
  });

export const routineExercisesSchema = z.object({ exercises: z.array(prescriptionInputSchema).max(40) });

type PrescriptionRow = {
  routine_id: string;
  exercise_id: string;
  name: string;
  variant: string | null;
  equipment: ExerciseEquipment;
  primary_muscles: Muscle[];
  secondary_muscles: Muscle[];
  sets: number;
  target_unit: TargetUnit;
  target_min: number | null;
  target_max: number | null;
  load: string | null;
  load_unit: LoadUnit;
  rest_seconds: number | null;
  instructions: string | null;
  superset_prev: boolean;
};

async function routineExercises(db: Queryable, routineIds: readonly string[]): Promise<Map<string, PrescribedExercise[]>> {
  const map = new Map<string, PrescribedExercise[]>();
  if (!routineIds.length) return map;
  const rows = (
    await db.query<PrescriptionRow>(
      `SELECT re.routine_id, re.exercise_id, e.name, e.variant, e.equipment, e.primary_muscles, e.secondary_muscles,
              re.sets, re.target_unit, re.target_min, re.target_max, re.load::text AS load, re.load_unit, re.rest_seconds, re.instructions,
              re.superset_prev
         FROM sport_routine_exercises re JOIN sport_exercises e ON e.id = re.exercise_id
        WHERE re.routine_id = ANY($1::uuid[]) ORDER BY re.routine_id, re.position`,
      [routineIds],
    )
  ).rows;
  for (const r of rows) {
    const list = map.get(r.routine_id) ?? [];
    list.push({
      exerciseId: r.exercise_id,
      name: r.name,
      variant: r.variant,
      equipment: r.equipment,
      primaryMuscles: r.primary_muscles,
      secondaryMuscles: r.secondary_muscles,
      sets: r.sets,
      targetUnit: r.target_unit,
      targetMin: r.target_min,
      targetMax: r.target_max,
      load: r.load === null ? null : Number(r.load),
      loadUnit: r.load_unit,
      restSeconds: r.rest_seconds,
      instructions: r.instructions,
      // La première ligne n'a pas de précédent, même si la case est restée cochée après un déplacement.
      supersetWithPrevious: r.superset_prev && list.length > 0,
    });
    map.set(r.routine_id, list);
  }
  return map;
}

/**
 * Remplace la liste des exercices d'une séance type (ordre compris). Ce n'est
 * que le modèle : les séances faites gardent leur instantané, d'où la liberté
 * de tout réécrire ici.
 */
export async function setRoutineExercises(
  db: Queryable,
  routineId: string,
  input: z.input<typeof routineExercisesSchema>,
  actor: Actor,
): Promise<void> {
  if (!z.uuid().safeParse(routineId).success) throw new AppError("NOT_FOUND", "séance introuvable");
  const data = routineExercisesSchema.parse(input);
  await withTransaction(db, async (client) => {
    const found = await client.query(`SELECT 1 FROM sport_routines WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [routineId]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "séance introuvable");
    const ids = [...new Set(data.exercises.map((e) => e.exerciseId))];
    const known = (
      await client.query<{ id: string; equipment: ExerciseEquipment }>(
        `SELECT id, equipment FROM sport_exercises WHERE id = ANY($1::uuid[]) AND archived_at IS NULL`,
        [ids],
      )
    ).rows;
    if (known.length !== ids.length) throw new AppError("INVALID_INPUT", "un exercice n'est plus dans la bibliothèque");
    await client.query(`DELETE FROM sport_routine_exercises WHERE routine_id = $1`, [routineId]);
    for (const [i, e] of data.exercises.entries()) {
      await client.query(
        `INSERT INTO sport_routine_exercises
           (routine_id, exercise_id, position, sets, target_unit, target_min, target_max, load, load_unit, rest_seconds, instructions,
            superset_prev)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          routineId,
          e.exerciseId,
          i + 1,
          e.sets,
          e.targetUnit,
          e.targetMin ?? null,
          e.targetMax ?? null,
          e.load ?? null,
          e.loadUnit,
          e.restSeconds ?? null,
          e.instructions,
          i > 0 && e.supersetWithPrevious,
        ],
      );
    }
    await audit(client, {
      actor,
      action: "sport.routine_exercises_saved",
      target: routineId,
      details: { exercises: data.exercises.length },
    });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "routine", verb: "updated" } });
  });
}

/** Duplique une séance type (texte, version allégée et exercices) à la fin de la rotation. */
export async function duplicateRoutine(db: Queryable, id: string, actor: Actor): Promise<Routine> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "séance introuvable");
  return withTransaction(db, async (client) => {
    const source = (
      await client.query<{ name: string; content: string | null; light_content: string | null }>(
        `SELECT name, content, light_content FROM sport_routines WHERE id = $1 AND archived_at IS NULL`,
        [id],
      )
    ).rows[0];
    if (!source) throw new AppError("NOT_FOUND", "séance introuvable");
    const name = `${source.name.slice(0, 72)} (copie)`;
    const copy = await createRoutine(client, { name, content: source.content, lightContent: source.light_content }, actor);
    await client.query(
      `INSERT INTO sport_routine_exercises
         (routine_id, exercise_id, position, sets, target_unit, target_min, target_max, load, load_unit, rest_seconds, instructions,
          superset_prev)
       SELECT $2, exercise_id, position, sets, target_unit, target_min, target_max, load, load_unit, rest_seconds, instructions,
              superset_prev
         FROM sport_routine_exercises WHERE routine_id = $1`,
      [id, copy.id],
    );
    await audit(client, { actor, action: "sport.routine_duplicated", target: copy.id, details: { from: id } });
    await emitEvent(client, { type: "sport.plan_changed", actor, payload: { what: "routine", verb: "duplicated" } });
    return { ...copy, exercises: (await routineExercises(client, [copy.id])).get(copy.id) ?? [] };
  });
}

/** Ce qu'était la séance type au moment de la séance faite (workouts.routine_snapshot). */
export type RoutineSnapshot = {
  version: 1;
  routineId: string;
  name: string;
  light: boolean;
  content: string | null;
  lightContent: string | null;
  exercises: PrescribedExercise[];
};

/** L'instantané d'une séance type, tel qu'il est à cet instant (même retirée de la rotation). */
export async function routineSnapshot(db: Queryable, routineId: string, light: boolean): Promise<RoutineSnapshot | null> {
  const routine = (
    await db.query<{ name: string; content: string | null; light_content: string | null }>(
      `SELECT name, content, light_content FROM sport_routines WHERE id = $1`,
      [routineId],
    )
  ).rows[0];
  if (!routine) return null;
  return {
    version: 1,
    routineId,
    name: routine.name,
    light,
    content: routine.content,
    lightContent: routine.light_content,
    exercises: (await routineExercises(db, [routineId])).get(routineId) ?? [],
  };
}
