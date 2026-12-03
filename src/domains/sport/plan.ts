import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, localDate } from "../../lib/time";

/**
 * Plan d'entraînement : réglages (jours d'entraînement, forme du jour), la
 * rotation des séances de salle et les compétences de calisthenics.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

// ── Réglages ───────────────────────────────────────────────────────────

export type SportSettings = { trainingWeekdays: number[]; readinessEnabled: boolean };

export const sportSettingsSchema = z.object({
  trainingWeekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  readinessEnabled: z.boolean().optional(),
});

export async function getSportSettings(db: Queryable): Promise<SportSettings> {
  const row = (
    await db.query<{ training_weekdays: number[]; readiness_enabled: boolean }>(
      `SELECT training_weekdays, readiness_enabled FROM sport_settings`,
    )
  ).rows[0];
  return { trainingWeekdays: row?.training_weekdays ?? [], readinessEnabled: row?.readiness_enabled ?? true };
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
    };
    await client.query(`UPDATE sport_settings SET training_weekdays = $1, readiness_enabled = $2`, [
      next.trainingWeekdays,
      next.readinessEnabled,
    ]);
    await audit(client, { actor, action: "sport.settings_changed", details: { ...next }, ...meta });
    return next;
  });
}

// ── Rotation ───────────────────────────────────────────────────────────

export type Routine = { id: string; position: number; name: string; content: string | null; lightContent: string | null };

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
  return (
    await db.query<{ id: string; position: number; name: string; content: string | null; light_content: string | null }>(
      `SELECT id, position, name, content, light_content FROM sport_routines WHERE archived_at IS NULL ORDER BY position, created_at`,
    )
  ).rows.map((r) => ({ id: r.id, position: r.position, name: r.name, content: r.content, lightContent: r.light_content }));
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
    return { id: row.id, position, name: data.name, content: data.content, lightContent: data.lightContent };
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
  });
}

/** Retire une séance de la rotation (les séances déjà faites gardent leur nom). */
export async function archiveRoutine(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "séance introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE sport_routines SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "séance introuvable");
    await audit(client, { actor, action: "sport.routine_archived", target: id });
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
