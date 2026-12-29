import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { patchOf } from "../../lib/patch";
import { localDate } from "../../lib/time";
import { createTaskLinkedTo, isClosed } from "../tasks/tasks";
import { personalContextId } from "../travel/places";
import { paceOf, type ObjectiveCard } from "./format";
import {
  LEARNING_KIND_IDS,
  LEARNING_KINDS,
  LEARNING_STAGE_IDS,
  learningDetail,
  learningPercent,
  type LearningKind,
  type LearningStage,
} from "./learning-format";

/**
 * Apprendre (ADR 0075) : une compétence ou un domaine de connaissance, avec ce
 * qu'Alex vise, une durée, une échéance, un plan par étapes et le temps passé.
 *
 * - Un apprentissage est un élément `learning` ; « À apprendre un jour » est sa
 *   liste d'envies.
 * - Le temps a deux sources, jamais recopiées l'une dans l'autre : ce qu'Alex
 *   saisit à la main (`learning_time`), et les séances de concentration
 *   terminées des tâches reliées à l'apprentissage par un lien universel.
 * - Un événement dit qu'un apprentissage a changé et sa sorte, jamais son
 *   titre, une étape ni une note.
 */
export type Learning = {
  id: string;
  title: string;
  /** Ce qu'Alex veut savoir ou savoir faire à la fin. */
  aim: string | null;
  kind: LearningKind;
  stage: LearningStage;
  targetHours: number | null;
  startedOn: string | null;
  targetOn: string | null;
  finishedOn: string | null;
  /** Minutes saisies à la main, minutes des séances de concentration, et leur somme. */
  manualMinutes: number;
  focusMinutes: number;
  minutes: number;
  stepsDone: number;
  stepsTotal: number;
  /** La première étape non cochée du plan. */
  nextStep: string | null;
  percent: number | null;
};

export type LearningStep = { id: string; position: number; label: string; dueOn: string | null; doneOn: string | null };
export type LearningTime = { id: string; spentOn: string; minutes: number; note: string | null };
export type LearningTask = { id: string; title: string; closed: boolean; focusMinutes: number };
export type LearningDetail = Learning & { steps: LearningStep[]; time: LearningTime[]; tasks: LearningTask[] };

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const learningShape = z.object({
  title: z.string().trim().min(1, "titre requis").max(200),
  aim: text(2000),
  kind: z.enum(LEARNING_KIND_IDS).default("skill"),
  stage: z.enum(LEARNING_STAGE_IDS).default("wish"),
  targetHours: z.number().positive().max(100_000).nullish(),
  startedOn: localDaySchema.nullish(),
  targetOn: localDaySchema.nullish(),
  finishedOn: localDaySchema.nullish(),
});
export const learningInputSchema = learningShape;
export const learningPatchSchema = patchOf(learningShape);

const stepShape = z.object({
  label: z.string().trim().min(1, "étape requise").max(200),
  dueOn: localDaySchema.nullish(),
  done: z.boolean().default(false),
});
export const learningStepInputSchema = stepShape;
export const learningStepPatchSchema = patchOf(stepShape);

export const learningTimeInputSchema = z.object({
  /** Vide : aujourd'hui. */
  spentOn: localDaySchema.nullish(),
  minutes: z.number().int().min(1).max(1440),
  note: text(200),
});

export const learningTaskInputSchema = z.object({ title: z.string().trim().min(1).max(500) });

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  kind: LearningKind;
  stage: LearningStage;
  target_hours: string | null;
  started_on: string | null;
  target_on: string | null;
  finished_on: string | null;
  manual_minutes: number;
  focus_minutes: number;
  steps_done: number;
  steps_total: number;
  next_step: string | null;
};

// Les tâches reliées, une fois chacune quel que soit le sens ou le nombre de liens ; une tâche archivée ne compte plus.
const LINKED_TASKS = `SELECT DISTINCT g.item_id AS goal_id, t.item_id AS task_id
    FROM learning_goals g
    JOIN item_links l ON l.from_item_id = g.item_id OR l.to_item_id = g.item_id
    JOIN tasks t ON t.item_id = CASE WHEN l.from_item_id = g.item_id THEN l.to_item_id ELSE l.from_item_id END
    JOIN items ti ON ti.id = t.item_id AND ti.archived_at IS NULL`;

// Une séance terminée a duré ce qui était prévu moins ce qui restait au moment de la fin.
const FOCUS_SECONDS = `GREATEST(0, fs.planned_seconds - COALESCE(fs.remaining_seconds, 0))`;

const SELECT = `SELECT g.item_id, i.title, i.summary, g.kind, g.stage, g.target_hours::text, g.started_on::text, g.target_on::text, g.finished_on::text,
       COALESCE((SELECT sum(m.minutes) FROM learning_time m WHERE m.goal_id = g.item_id), 0)::int AS manual_minutes,
       COALESCE((SELECT round(sum(${FOCUS_SECONDS}) / 60.0) FROM (${LINKED_TASKS}) lt
                  JOIN focus_sessions fs ON fs.task_id = lt.task_id AND fs.ended_at IS NOT NULL
                 WHERE lt.goal_id = g.item_id), 0)::int AS focus_minutes,
       (SELECT count(*) FROM learning_steps s WHERE s.goal_id = g.item_id AND s.done_on IS NOT NULL)::int AS steps_done,
       (SELECT count(*) FROM learning_steps s WHERE s.goal_id = g.item_id)::int AS steps_total,
       (SELECT s.label FROM learning_steps s WHERE s.goal_id = g.item_id AND s.done_on IS NULL ORDER BY s.position, s.id LIMIT 1) AS next_step
  FROM learning_goals g JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL`;

function toLearning(r: Row): Learning {
  const targetHours = r.target_hours === null ? null : Number(r.target_hours);
  const minutes = r.manual_minutes + r.focus_minutes;
  const counts = { targetHours, minutes, stepsDone: r.steps_done, stepsTotal: r.steps_total };
  return {
    id: r.item_id,
    title: r.title,
    aim: r.summary,
    kind: r.kind,
    stage: r.stage,
    targetHours,
    startedOn: r.started_on,
    targetOn: r.target_on,
    finishedOn: r.finished_on,
    manualMinutes: r.manual_minutes,
    focusMinutes: r.focus_minutes,
    minutes,
    stepsDone: r.steps_done,
    stepsTotal: r.steps_total,
    nextStep: r.next_step,
    percent: r.stage === "done" ? 100 : learningPercent(counts),
  };
}

/** Tous les apprentissages : en cours d'abord, puis en pause, la liste d'envies, les acquis et les abandonnés. */
export async function listLearning(db: Queryable): Promise<Learning[]> {
  return (
    await db.query<Row>(
      `${SELECT} ORDER BY CASE g.stage WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'wish' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
                g.target_on NULLS LAST, i.created_at LIMIT 1000`,
    )
  ).rows.map(toLearning);
}

export async function getLearning(db: Queryable, id: string): Promise<LearningDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE g.item_id = $1`, [id])).rows[0];
  if (!row) return null;
  const steps = (
    await db.query<{ id: string; position: number; label: string; due_on: string | null; done_on: string | null }>(
      `SELECT id, position, label, due_on::text, done_on::text FROM learning_steps WHERE goal_id = $1 ORDER BY position, id`,
      [id],
    )
  ).rows.map((s) => ({ id: s.id, position: s.position, label: s.label, dueOn: s.due_on, doneOn: s.done_on }));
  const time = (
    await db.query<{ id: string; spent_on: string; minutes: number; note: string | null }>(
      `SELECT id, spent_on::text, minutes, note FROM learning_time WHERE goal_id = $1 ORDER BY spent_on DESC, created_at DESC LIMIT 500`,
      [id],
    )
  ).rows.map((t) => ({ id: t.id, spentOn: t.spent_on, minutes: t.minutes, note: t.note }));
  const tasks = (
    await db.query<{ id: string; title: string; status: string; focus_minutes: number }>(
      `SELECT lt.task_id AS id, ti.title, t.status,
              COALESCE((SELECT round(sum(${FOCUS_SECONDS}) / 60.0) FROM focus_sessions fs
                         WHERE fs.task_id = lt.task_id AND fs.ended_at IS NOT NULL), 0)::int AS focus_minutes
         FROM (${LINKED_TASKS}) lt JOIN tasks t ON t.item_id = lt.task_id JOIN items ti ON ti.id = lt.task_id
        WHERE lt.goal_id = $1 ORDER BY ti.created_at`,
      [id],
    )
  ).rows.map((t) => ({ id: t.id, title: t.title, closed: isClosed(t.status), focusMinutes: t.focus_minutes }));
  return { ...toLearning(row), steps, time, tasks };
}

/** Les dates qui vont avec un état : un début quand on commence, une fin seulement quand c'est acquis. */
function datesFor(
  stage: LearningStage,
  given: { startedOn: string | null; targetOn: string | null; finishedOn: string | null },
  today: string,
): { startedOn: string | null; targetOn: string | null; finishedOn: string | null } {
  const startedOn = given.startedOn ?? (stage === "active" || stage === "done" ? today : null);
  const finishedOn = stage === "done" ? (given.finishedOn ?? today) : null;
  if (given.targetOn && startedOn && given.targetOn < startedOn) throw new AppError("INVALID_INPUT", "l'échéance doit suivre le début");
  if (finishedOn && startedOn && finishedOn < startedOn) throw new AppError("INVALID_INPUT", "la fin doit suivre le début");
  return { startedOn, targetOn: given.targetOn, finishedOn };
}

type Part = "goal" | "step" | "time" | "task";
const changed = (db: Queryable, actor: Actor, itemId: string, part: Part, action: "created" | "updated" | "removed", kind: LearningKind) =>
  emitEvent(db, { type: "objective.learning_changed", actor, itemId, payload: { part, action, kind } });

async function lockGoal(db: Queryable, id: string): Promise<Row> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "apprentissage introuvable");
  // Le verrou d'abord, sur la ligne seule : la lecture complète agrège d'autres tables.
  const locked = (
    await db.query(
      `SELECT 1 FROM learning_goals g JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL WHERE g.item_id = $1 FOR UPDATE OF g`,
      [id],
    )
  ).rowCount;
  if (!locked) throw new AppError("NOT_FOUND", "apprentissage introuvable");
  return (await db.query<Row>(`${SELECT} WHERE g.item_id = $1`, [id])).rows[0]!;
}

export async function createLearning(
  db: Queryable,
  input: z.input<typeof learningInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = learningInputSchema.parse(input);
  const dates = datesFor(
    data.stage,
    { startedOn: data.startedOn ?? null, targetOn: data.targetOn ?? null, finishedOn: data.finishedOn ?? null },
    today,
  );
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "learning",
        title: data.title,
        summary: data.aim,
        contextId: await personalContextId(client),
        metadata: { module: "hall-of-fame" },
      },
      actor,
    );
    await client.query(
      `INSERT INTO learning_goals (item_id, kind, stage, target_hours, started_on, target_on, finished_on) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [item.id, data.kind, data.stage, data.targetHours ?? null, dates.startedOn, dates.targetOn, dates.finishedOn],
    );
    await changed(client, actor, item.id, "goal", "created", data.kind);
    return item.id;
  });
}

export async function updateLearning(
  db: Queryable,
  id: string,
  patch: z.input<typeof learningPatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = learningPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = toLearning(await lockGoal(client, id));
    if (data.title !== undefined || data.aim !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title !== undefined ? { title: data.title } : {}), ...(data.aim !== undefined ? { summary: data.aim } : {}) },
        actor,
      );
    }
    const stage = data.stage ?? current.stage;
    const dates = datesFor(
      stage,
      {
        startedOn: data.startedOn !== undefined ? (data.startedOn ?? null) : current.startedOn,
        targetOn: data.targetOn !== undefined ? (data.targetOn ?? null) : current.targetOn,
        // Une fin déjà notée reste ; quitter « acquis » l'efface (datesFor).
        finishedOn: data.finishedOn !== undefined ? (data.finishedOn ?? null) : current.finishedOn,
      },
      today,
    );
    const kind = data.kind ?? current.kind;
    await client.query(
      `UPDATE learning_goals SET kind = $2, stage = $3, target_hours = $4, started_on = $5, target_on = $6, finished_on = $7 WHERE item_id = $1`,
      [
        id,
        kind,
        stage,
        data.targetHours !== undefined ? (data.targetHours ?? null) : current.targetHours,
        dates.startedOn,
        dates.targetOn,
        dates.finishedOn,
      ],
    );
    await changed(client, actor, id, "goal", "updated", kind);
  });
}

/** Retire un apprentissage : l'élément est archivé ; les tâches reliées restent dans Tâches. */
export async function removeLearning(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const current = await lockGoal(client, id);
    await archiveItem(client, id, actor);
    await changed(client, actor, id, "goal", "removed", current.kind);
  });
}

export async function addLearningStep(
  db: Queryable,
  goalId: string,
  input: z.input<typeof learningStepInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = learningStepInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const goal = await lockGoal(client, goalId);
    if (goal.steps_total >= 100) throw new AppError("INVALID_INPUT", "un plan compte au plus 100 étapes");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO learning_steps (goal_id, position, label, due_on, done_on)
         VALUES ($1, (SELECT COALESCE(max(position) + 1, 0) FROM learning_steps WHERE goal_id = $1), $2, $3, $4) RETURNING id`,
        [goalId, data.label, data.dueOn ?? null, data.done ? today : null],
      )
    ).rows[0]!.id;
    await changed(client, actor, goalId, "step", "created", goal.kind);
    return id;
  });
}

async function goalOfStep(db: Queryable, table: "learning_steps" | "learning_time", id: string, what: string): Promise<string> {
  const row = z.uuid().safeParse(id).success
    ? (await db.query<{ goal_id: string }>(`SELECT goal_id FROM ${table} WHERE id = $1`, [id])).rows[0]
    : null;
  if (!row) throw new AppError("NOT_FOUND", `${what} introuvable`);
  return row.goal_id;
}

export async function updateLearningStep(
  db: Queryable,
  id: string,
  patch: z.input<typeof learningStepPatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = learningStepPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const goal = await lockGoal(client, await goalOfStep(client, "learning_steps", id, "étape"));
    // Cocher date l'étape d'aujourd'hui, une seule fois ; décocher efface la date.
    await client.query(
      `UPDATE learning_steps SET label = COALESCE($2, label),
              due_on = CASE WHEN $3::boolean THEN $4::date ELSE due_on END,
              done_on = CASE WHEN $5::boolean IS NULL THEN done_on WHEN $5 THEN COALESCE(done_on, $6::date) ELSE NULL END
        WHERE id = $1`,
      [id, data.label ?? null, data.dueOn !== undefined, data.dueOn ?? null, data.done ?? null, today],
    );
    await changed(client, actor, goal.item_id, "step", "updated", goal.kind);
  });
}

export async function removeLearningStep(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const goal = await lockGoal(client, await goalOfStep(client, "learning_steps", id, "étape"));
    await client.query(`DELETE FROM learning_steps WHERE id = $1`, [id]);
    await changed(client, actor, goal.item_id, "step", "removed", goal.kind);
  });
}

export async function addLearningTime(
  db: Queryable,
  goalId: string,
  input: z.input<typeof learningTimeInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = learningTimeInputSchema.parse(input);
  const spentOn = data.spentOn ?? today;
  if (spentOn > today) throw new AppError("INVALID_INPUT", "ce jour n'est pas encore arrivé");
  return withTransaction(db, async (client) => {
    const goal = await lockGoal(client, goalId);
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO learning_time (goal_id, spent_on, minutes, note) VALUES ($1, $2, $3, $4) RETURNING id`,
        [goalId, spentOn, data.minutes, data.note],
      )
    ).rows[0]!.id;
    await changed(client, actor, goalId, "time", "created", goal.kind);
    return id;
  });
}

export async function removeLearningTime(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const goal = await lockGoal(client, await goalOfStep(client, "learning_time", id, "temps"));
    await client.query(`DELETE FROM learning_time WHERE id = $1`, [id]);
    await changed(client, actor, goal.item_id, "time", "removed", goal.kind);
  });
}

/** Crée une tâche reliée à l'apprentissage : ses séances de concentration compteront dans le temps passé. */
export async function addLearningTask(
  db: Queryable,
  goalId: string,
  input: z.input<typeof learningTaskInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = learningTaskInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const goal = await lockGoal(client, goalId);
    const task = await createTaskLinkedTo(
      client,
      { title: data.title, notes: `${LEARNING_KINDS[goal.kind]} : « ${goal.title} ».`, contextId: await personalContextId(client) },
      { itemId: goalId, relation: "related" },
      actor,
    );
    await changed(client, actor, goalId, "task", "created", goal.kind);
    return task.id;
  });
}

/** La carte d'un apprentissage pour l'aperçu des objectifs ; la liste d'envies et les pauses n'en ont pas. */
export function learningCard(goal: Learning, today: string): ObjectiveCard | null {
  if (goal.stage === "wish" || goal.stage === "paused") return null;
  const status = goal.stage === "done" ? "achieved" : goal.stage === "dropped" ? "abandoned" : "active";
  return {
    id: goal.id,
    area: "perso",
    title: goal.title,
    href: `/objectifs/perso/apprendre/${goal.id}`,
    origin: "Apprendre",
    detail: learningDetail(goal),
    percent: goal.percent,
    pace:
      status === "achieved"
        ? "done"
        : status === "abandoned" || goal.percent === null
          ? null
          : paceOf(goal.percent, goal.startedOn, goal.targetOn, today),
    startsOn: goal.startedOn,
    endsOn: goal.targetOn,
    status,
  };
}
