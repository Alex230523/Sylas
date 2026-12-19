import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { addDays, isLocalDate, localDate, startOfLocalDay, startOfWeek, TIME_ZONE } from "../../lib/time";
import { nextDueDate } from "./recurrence";
import { parseRecurrence } from "./recurrence-rules";
import { urgencyLevel, urgencyScore, type UrgencyLevel } from "./urgency";

/**
 * Tâches : création, modification, changement d'état, vues.
 *
 * Une tâche = une ligne `items` (titre, notes, contexte, recherche) + une
 * ligne `tasks` (état, échéance, importance…). Chaque fonction écrit les deux
 * ET ses événements dans la même transaction (règle 5 d'AGENTS.md).
 *
 * Règles métier (cahier des charges « Tâches ») :
 * - terminer une tâche termine ses sous-tâches encore ouvertes ;
 * - terminer une tâche récurrente crée la suivante (avec ses sous-tâches
 *   remises à faire), liée à la précédente par « Créé depuis » ;
 * - l'urgence n'est pas stockée : elle se calcule à l'affichage (urgency.ts).
 */
export const TASK_STATUSES = ["inbox", "todo", "in_progress", "waiting", "someday", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  inbox: "À trier",
  todo: "À faire",
  in_progress: "En cours",
  waiting: "En attente",
  someday: "Un jour peut-être",
  done: "Faite",
  cancelled: "Abandonnée",
};

export const IMPORTANCE_LABELS: Record<number, string> = { 1: "Basse", 2: "Normale", 3: "Haute", 4: "Critique" };

const CLOSED: readonly TaskStatus[] = ["done", "cancelled"];
export function isClosed(status: string): boolean {
  return (CLOSED as readonly string[]).includes(status);
}

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const localDateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
export const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");
export const recurrenceSchema = z.string().refine((rule) => parseRecurrence(rule) !== null, "répétition non prise en charge");
const importance = z.number().int().min(1).max(4);

/** Champs d'une nouvelle tâche (sans les règles croisées, pour pouvoir en retirer). */
export const taskFieldsSchema = z.object({
  title: z.string().trim().min(1).max(500),
  notes: z.string().trim().max(5000).nullish(),
  contextId: slug.nullish(),
  projectId: z.uuid().nullish(),
  parentTaskId: z.uuid().nullish(),
  categoryId: slug.nullish(),
  status: z.enum(TASK_STATUSES).default("todo"),
  importance: importance.default(2),
  dueOn: localDateSchema.nullish(),
  dueTime: localTimeSchema.nullish(),
  plannedOn: localDateSchema.nullish(),
  estimateMinutes: z.number().int().min(1).max(1440).nullish(),
  waitingFor: z.string().trim().min(1).max(200).nullish(),
  heading: z.string().trim().min(1).max(100).nullish(),
  recurrence: recurrenceSchema.nullish(),
  recurrenceBasis: z.enum(["due", "completion"]).nullish(),
  // Import (Notion) : une tâche venue d'ailleurs garde son identifiant d'origine (pas de doublon au rejeu).
  source: z
    .string()
    .regex(/^[a-z0-9][a-z0-9:_-]*$/)
    .default("sylas"),
  externalId: z.string().min(1).max(500).nullish(),
});

/** Règle croisée : une heure d'échéance n'a de sens qu'avec une date. */
export function dueTimeNeedsDate<T extends z.ZodType<{ dueTime?: string | null; dueOn?: string | null }>>(schema: T) {
  return schema.refine((t) => !t.dueTime || Boolean(t.dueOn), { message: "une heure d'échéance demande une date", path: ["dueTime"] });
}

export const taskInputSchema = dueTimeNeedsDate(taskFieldsSchema);

export type TaskInput = z.input<typeof taskInputSchema>;

export const taskPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(500).optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    contextId: slug.nullable().optional(),
    projectId: z.uuid().nullable().optional(),
    categoryId: slug.nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    importance: importance.optional(),
    dueOn: localDateSchema.nullable().optional(),
    dueTime: localTimeSchema.nullable().optional(),
    plannedOn: localDateSchema.nullable().optional(),
    estimateMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    waitingFor: z.string().trim().min(1).max(200).nullable().optional(),
    heading: z.string().trim().min(1).max(100).nullable().optional(),
    recurrence: recurrenceSchema.nullable().optional(),
    recurrenceBasis: z.enum(["due", "completion"]).optional(),
    position: z.number().int().min(0).max(1_000_000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

export type TaskPatch = z.input<typeof taskPatchSchema>;

export type Task = {
  id: string;
  title: string;
  notes: string | null;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  projectId: string | null;
  projectTitle: string | null;
  parentTaskId: string | null;
  parentTitle: string | null;
  categoryId: string | null;
  categoryLabel: string | null;
  status: TaskStatus;
  importance: number;
  dueOn: string | null;
  dueTime: string | null;
  /** Une occurrence reportée seule (plan unique 22) : la date que la série avait prévue pour elle. */
  seriesDueOn: string | null;
  plannedOn: string | null;
  estimateMinutes: number | null;
  waitingFor: string | null;
  heading: string | null;
  recurrence: string | null;
  recurrenceBasis: "due" | "completion" | null;
  position: number;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  source: string;
  subtasksTotal: number;
  subtasksOpen: number;
  urgency: number;
  urgencyLevel: UrgencyLevel;
};

type TaskRecord = {
  id: string;
  title: string;
  notes: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  project_id: string | null;
  project_title: string | null;
  parent_task_id: string | null;
  parent_title: string | null;
  category_id: string | null;
  category_label: string | null;
  status: TaskStatus;
  importance: number;
  due_on: string | null;
  series_due_on: string | null;
  due_time: string | null;
  planned_on: string | null;
  estimate_minutes: number | null;
  waiting_for: string | null;
  heading: string | null;
  recurrence: string | null;
  recurrence_basis: "due" | "completion" | null;
  position: number;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  source: string;
  subtasks_total: number;
  subtasks_open: number;
};

const SELECT_TASK = `
  SELECT i.id, i.title, i.summary AS notes, i.context_id, c.label AS context_label, c.color AS context_color,
         t.project_id, pi.title AS project_title, t.parent_task_id, parent.title AS parent_title,
         t.category_id, tc.label AS category_label, t.status, t.importance, t.due_on, t.series_due_on,
         to_char(t.due_time, 'HH24:MI') AS due_time, t.planned_on, t.estimate_minutes, t.waiting_for, t.heading,
         t.recurrence, t.recurrence_basis, t.position, t.completed_at, i.created_at, i.updated_at, i.source,
         (SELECT count(*) FROM tasks s JOIN items si ON si.id = s.item_id
           WHERE s.parent_task_id = t.item_id AND si.archived_at IS NULL)::int AS subtasks_total,
         (SELECT count(*) FROM tasks s JOIN items si ON si.id = s.item_id
           WHERE s.parent_task_id = t.item_id AND si.archived_at IS NULL AND s.status NOT IN ('done', 'cancelled'))::int AS subtasks_open
    FROM tasks t
    JOIN items i ON i.id = t.item_id
    LEFT JOIN contexts c ON c.id = i.context_id
    LEFT JOIN items pi ON pi.id = t.project_id
    LEFT JOIN items parent ON parent.id = t.parent_task_id
    LEFT JOIN task_categories tc ON tc.id = t.category_id`;

function toTask(r: TaskRecord, today: string): Task {
  const urgency = urgencyScore({ importance: r.importance, dueOn: r.due_on, plannedOn: r.planned_on, status: r.status }, today);
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    projectId: r.project_id,
    projectTitle: r.project_title,
    parentTaskId: r.parent_task_id,
    parentTitle: r.parent_title,
    categoryId: r.category_id,
    categoryLabel: r.category_label,
    status: r.status,
    importance: r.importance,
    dueOn: r.due_on,
    seriesDueOn: r.series_due_on,
    dueTime: r.due_time,
    plannedOn: r.planned_on,
    estimateMinutes: r.estimate_minutes,
    waitingFor: r.waiting_for,
    heading: r.heading,
    recurrence: r.recurrence,
    recurrenceBasis: r.recurrence_basis,
    position: r.position,
    completedAt: r.completed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    source: r.source,
    subtasksTotal: r.subtasks_total,
    subtasksOpen: r.subtasks_open,
    urgency,
    urgencyLevel: urgencyLevel(urgency),
  };
}

const FK_MESSAGES: Record<string, string> = {
  tasks_project_id_fkey: "projet introuvable",
  tasks_parent_task_id_fkey: "tâche parente introuvable",
  tasks_category_id_fkey: "catégorie introuvable",
  items_context_id_fkey: "contexte introuvable",
};

/** Traduit une clé étrangère manquante en message clair (400) plutôt qu'en panne (503). */
async function translateForeignKeys<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const constraint = foreignKeyConstraint(error);
    if (constraint) throw new AppError("INVALID_INPUT", FK_MESSAGES[constraint] ?? "référence introuvable");
    throw error;
  }
}

export async function getTask(db: Queryable, id: string, today = localDate()): Promise<Task | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<TaskRecord>(`${SELECT_TASK} WHERE t.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toTask(row, today) : undefined;
}

export async function createTask(db: Queryable, input: TaskInput, actor: Actor): Promise<Task> {
  const data = taskInputSchema.parse(input);
  return translateForeignKeys(() =>
    withTransaction(db, async (client) => {
      let contextId = data.contextId;
      let projectId = data.projectId ?? null;
      if (data.parentTaskId) {
        // Une sous-tâche hérite du projet et du contexte de sa tâche parente, sauf choix contraire.
        const parent = (
          await client.query<{ project_id: string | null; context_id: string | null }>(
            `SELECT t.project_id, i.context_id FROM tasks t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`,
            [data.parentTaskId],
          )
        ).rows[0];
        if (!parent) throw new AppError("INVALID_INPUT", "tâche parente introuvable");
        projectId ??= parent.project_id;
        if (contextId === undefined) contextId = parent.context_id;
      }
      if (projectId && contextId === undefined) {
        contextId = (await client.query<{ context_id: string | null }>(`SELECT context_id FROM items WHERE id = $1`, [projectId])).rows[0]
          ?.context_id;
      }
      const item = await createItem(
        client,
        {
          kind: "task",
          title: data.title,
          summary: data.notes ?? null,
          contextId: contextId ?? null,
          source: data.source,
          externalId: data.externalId ?? null,
        },
        actor,
      );
      const basis = data.recurrence ? (data.recurrenceBasis ?? "due") : null;
      await client.query(
        `INSERT INTO tasks (item_id, project_id, parent_task_id, category_id, status, importance, due_on, due_time, planned_on,
                            estimate_minutes, waiting_for, heading, recurrence, recurrence_basis, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CASE WHEN $5 IN ('done', 'cancelled') THEN now() END)`,
        [
          item.id,
          projectId,
          data.parentTaskId ?? null,
          data.categoryId ?? null,
          data.status,
          data.importance,
          data.dueOn ?? null,
          data.dueTime ?? null,
          data.plannedOn ?? null,
          data.estimateMinutes ?? null,
          data.waitingFor ?? null,
          data.heading ?? null,
          data.recurrence ?? null,
          basis,
        ],
      );
      return (await getTask(client, item.id))!;
    }),
  );
}

/**
 * Crée une tâche déjà reliée à un autre élément (« Prépare » tel événement,
 * « Fait suite à »…), dans une seule transaction.
 */
export async function createTaskLinkedTo(
  db: Queryable,
  input: TaskInput,
  link: { itemId: string; relation: "prepares" | "follows_up" | "related" },
  actor: Actor,
): Promise<Task> {
  return withTransaction(db, async (client) => {
    const task = await createTask(client, input, actor);
    await linkItems(client, { fromItemId: task.id, toItemId: link.itemId, relation: link.relation }, actor);
    return task;
  });
}

/** Colonnes de `tasks` modifiables par un patch, avec le nom du champ dans l'événement. */
const COLUMNS = {
  projectId: "project_id",
  categoryId: "category_id",
  importance: "importance",
  dueOn: "due_on",
  dueTime: "due_time",
  plannedOn: "planned_on",
  estimateMinutes: "estimate_minutes",
  waitingFor: "waiting_for",
  heading: "heading",
  recurrence: "recurrence",
  recurrenceBasis: "recurrence_basis",
  position: "position",
} as const satisfies Partial<Record<keyof z.infer<typeof taskPatchSchema>, string>>;

export async function updateTask(db: Queryable, id: string, patch: TaskPatch, actor: Actor, today = localDate()): Promise<Task> {
  const data = taskPatchSchema.parse(patch);
  return translateForeignKeys(() =>
    withTransaction(db, async (client) => {
      const current = (
        await client.query<TaskRecord>(`${SELECT_TASK} WHERE t.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF t`, [id])
      ).rows[0];
      if (!current) throw new AppError("NOT_FOUND");

      const fields = await updateItem(client, id, { title: data.title, summary: data.notes, contextId: data.contextId }, actor, {
        emit: false,
      });

      // Valeurs finales (patch fusionné avec l'existant) pour vérifier la cohérence avant d'écrire.
      const next = {
        project_id: data.projectId === undefined ? current.project_id : data.projectId,
        category_id: data.categoryId === undefined ? current.category_id : data.categoryId,
        importance: data.importance ?? current.importance,
        due_on: data.dueOn === undefined ? current.due_on : data.dueOn,
        due_time: data.dueTime === undefined ? current.due_time : data.dueTime,
        planned_on: data.plannedOn === undefined ? current.planned_on : data.plannedOn,
        estimate_minutes: data.estimateMinutes === undefined ? current.estimate_minutes : data.estimateMinutes,
        waiting_for: data.waitingFor === undefined ? current.waiting_for : data.waitingFor,
        heading: data.heading === undefined ? current.heading : data.heading,
        recurrence: data.recurrence === undefined ? current.recurrence : data.recurrence,
        recurrence_basis: data.recurrenceBasis ?? current.recurrence_basis,
        position: data.position ?? current.position,
      };
      // Retirer l'échéance retire aussi l'heure ; retirer la répétition retire sa base.
      if (!next.due_on) next.due_time = null;
      if (!next.recurrence) next.recurrence_basis = null;
      else next.recurrence_basis ??= "due";

      const sets: string[] = [];
      const values: unknown[] = [id];
      for (const [field, column] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, (typeof COLUMNS)[keyof typeof COLUMNS]][]) {
        const before = current[column];
        const after = next[column];
        if ((before ?? null) === (after ?? null)) continue;
        values.push(after ?? null);
        sets.push(`${column} = $${values.length}`);
        fields.push(field);
      }
      // Une échéance changée depuis la tâche déplace la série : l'éventuel report d'une seule occurrence est oublié.
      if (fields.includes("dueOn") && current.series_due_on) sets.push("series_due_on = NULL");
      if (sets.length) {
        await client.query(`UPDATE tasks SET ${sets.join(", ")} WHERE item_id = $1`, values);
        // L'élément est « modifié » même si seul un champ de la tâche a changé (tri des éléments récents).
        await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
      }
      if (fields.length) await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
      if (data.status && data.status !== current.status) await applyStatus(client, current, data.status, actor, today);
      return (await getTask(client, id, today))!;
    }),
  );
}

/**
 * « Reporter à demain » (plan unique 22) : déplace la date de CETTE tâche. Pour une tâche répétée,
 * la série garde son rythme : la date qu'elle avait prévue reste dans `series_due_on`, et la suivante
 * se calcule depuis elle. Une tâche sans échéance mais planifiée déplace sa date de planification.
 */
export async function postponeTask(db: Queryable, id: string, to: string, actor: Actor, today = localDate()): Promise<Task> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  const day = localDateSchema.parse(to);
  if (day < today) throw new AppError("INVALID_INPUT", "on ne reporte pas dans le passé");
  return withTransaction(db, async (client) => {
    const current = (await client.query<TaskRecord>(`${SELECT_TASK} WHERE t.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF t`, [id]))
      .rows[0];
    if (!current) throw new AppError("NOT_FOUND");
    if (isClosed(current.status)) throw new AppError("CONFLICT", "cette tâche est déjà faite");
    const planned = !current.due_on && current.planned_on !== null;
    const field = planned ? "plannedOn" : "dueOn";
    if ((planned ? current.planned_on : current.due_on) !== day) {
      await client.query(
        planned
          ? `UPDATE tasks SET planned_on = $2 WHERE item_id = $1`
          : `UPDATE tasks SET series_due_on = CASE WHEN recurrence IS NOT NULL THEN coalesce(series_due_on, due_on) END, due_on = $2
              WHERE item_id = $1`,
        [id, day],
      );
      await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
      await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: [field] } });
    }
    return (await getTask(client, id, today))!;
  });
}

/** Change l'état d'une tâche (case à cocher, menu « en attente »…). */
export async function setTaskStatus(db: Queryable, id: string, status: TaskStatus, actor: Actor, today = localDate()): Promise<Task> {
  return updateTask(db, id, { status }, actor, today);
}

async function applyStatus(client: PoolClient, current: TaskRecord, to: TaskStatus, actor: Actor, today: string): Promise<void> {
  const from = current.status;
  const wasClosed = isClosed(from);
  await client.query(
    `UPDATE tasks SET status = $2,
            completed_at = CASE WHEN $2 IN ('done', 'cancelled') THEN coalesce(completed_at, now()) END
      WHERE item_id = $1`,
    [current.id, to],
  );
  await emitEvent(client, { type: "task.status_changed", actor, itemId: current.id, payload: { from, to } });
  if (to !== "done") return;

  // Les sous-tâches encore ouvertes sont faites avec leur tâche.
  const open = await client.query<{ item_id: string; status: TaskStatus }>(
    `SELECT s.item_id, s.status FROM tasks s JOIN items si ON si.id = s.item_id
      WHERE s.parent_task_id = $1 AND si.archived_at IS NULL AND s.status NOT IN ('done', 'cancelled')
      FOR UPDATE OF s`,
    [current.id],
  );
  if (open.rows.length) {
    await client.query(`UPDATE tasks SET status = 'done', completed_at = now() WHERE item_id = ANY($1::uuid[])`, [
      open.rows.map((r) => r.item_id),
    ]);
  }
  for (const sub of open.rows) {
    await emitEvent(client, { type: "task.status_changed", actor, itemId: sub.item_id, payload: { from: sub.status, to: "done" } });
  }

  let nextTaskId: string | null = null;
  if (current.recurrence && !wasClosed) nextTaskId = await spawnNextOccurrence(client, current, actor, today);
  await emitEvent(client, {
    type: "task.completed",
    actor,
    itemId: current.id,
    payload: { recurring: Boolean(current.recurrence), nextTaskId },
  });
  // Une tâche est faite quand toutes ses sous-tâches le sont (demande d'Alex du 17 décembre) :
  // cocher la dernière sous-tâche coche la tâche, qui suit à son tour ses propres règles.
  if (current.parent_task_id) await completeParentIfDone(client, current.parent_task_id, actor, today);
}

async function completeParentIfDone(client: PoolClient, parentId: string, actor: Actor, today: string): Promise<void> {
  const parent = (
    await client.query<TaskRecord>(`${SELECT_TASK} WHERE t.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF t`, [parentId])
  ).rows[0];
  if (!parent || isClosed(parent.status)) return;
  const open = await client.query(
    `SELECT 1 FROM tasks s JOIN items si ON si.id = s.item_id
      WHERE s.parent_task_id = $1 AND si.archived_at IS NULL AND s.status NOT IN ('done', 'cancelled') LIMIT 1`,
    [parentId],
  );
  if (open.rowCount) return;
  await applyStatus(client, parent, "done", actor, today);
}

/** Crée l'occurrence suivante d'une tâche récurrente (et ses sous-tâches, remises à faire). */
async function spawnNextOccurrence(client: PoolClient, current: TaskRecord, actor: Actor, today: string): Promise<string | null> {
  // Une occurrence reportée seule garde la date de la série : la suivante se calcule depuis elle (plan unique 22).
  const dueOn = nextDueDate(current.recurrence!, current.recurrence_basis ?? "due", current.series_due_on ?? current.due_on, today);
  if (!dueOn) return null;
  const next = await createTask(
    client,
    {
      title: current.title,
      notes: current.notes,
      contextId: current.context_id,
      projectId: current.project_id,
      parentTaskId: current.parent_task_id,
      categoryId: current.category_id,
      status: "todo",
      importance: current.importance,
      dueOn,
      dueTime: current.due_time,
      estimateMinutes: current.estimate_minutes,
      heading: current.heading,
      recurrence: current.recurrence,
      recurrenceBasis: current.recurrence_basis,
    },
    actor,
  );
  const subtasks = await client.query<TaskRecord>(
    `${SELECT_TASK} WHERE t.parent_task_id = $1 AND i.archived_at IS NULL ORDER BY t.position, i.created_at`,
    [current.id],
  );
  for (const sub of subtasks.rows) {
    await createTask(
      client,
      {
        title: sub.title,
        notes: sub.notes,
        contextId: sub.context_id,
        parentTaskId: next.id,
        categoryId: sub.category_id,
        importance: sub.importance,
        estimateMinutes: sub.estimate_minutes,
        heading: sub.heading,
      },
      actor,
    );
  }
  await linkItems(client, { fromItemId: next.id, toItemId: current.id, relation: "created_from" }, actor);
  return next.id;
}

/** Archive une tâche et ses sous-tâches (elles restent dans le journal et l'historique des liens). */
export async function archiveTask(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const ids = await client.query<{ id: string }>(
      `WITH RECURSIVE tree AS (
         SELECT item_id FROM tasks WHERE item_id = $1
         UNION ALL
         SELECT t.item_id FROM tasks t JOIN tree ON t.parent_task_id = tree.item_id
       )
       SELECT tree.item_id AS id FROM tree JOIN items i ON i.id = tree.item_id WHERE i.archived_at IS NULL`,
      [id],
    );
    if (!ids.rows.length) throw new AppError("NOT_FOUND");
    for (const row of ids.rows) await archiveItem(client, row.id, actor);
  });
}

// ── Vues ──────────────────────────────────────────────────────────────────

export const TASK_VIEWS = ["aujourdhui", "a-trier", "contextes", "a-venir", "en-attente", "un-jour", "faites"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

export const VIEW_LABELS: Record<TaskView, string> = {
  aujourdhui: "Aujourd'hui",
  "a-trier": "À trier",
  contextes: "Par contexte",
  "a-venir": "À venir",
  "en-attente": "En attente",
  "un-jour": "Un jour peut-être",
  faites: "Faites",
};

// Une sous-tâche n'apparaît dans les listes que si elle a sa propre date ; sinon elle reste sous sa tâche.
const VISIBLE_IN_LISTS = `(t.parent_task_id IS NULL OR t.due_on IS NOT NULL OR t.planned_on IS NOT NULL)`;

const VIEW_FILTERS: Record<TaskView, string> = {
  aujourdhui: `t.status IN ('todo', 'in_progress') AND (t.due_on <= $1::date OR t.planned_on <= $1::date) AND ${VISIBLE_IN_LISTS}`,
  "a-trier": `t.status = 'inbox'`,
  contextes: `t.status IN ('todo', 'in_progress') AND ${VISIBLE_IN_LISTS}`,
  "a-venir": `t.status IN ('todo', 'in_progress') AND t.due_on > $1::date AND t.due_on <= $1::date + 14 AND ${VISIBLE_IN_LISTS}`,
  "en-attente": `t.status = 'waiting'`,
  "un-jour": `t.status = 'someday'`,
  faites: `t.status IN ('done', 'cancelled') AND t.completed_at > now() - interval '30 days'`,
};

/** Tâches d'une vue, triées comme Alex les lit (urgence, date, ordre manuel). */
export async function listTasks(
  db: Queryable,
  options: { view?: TaskView; projectId?: string; parentTaskId?: string; contextId?: string; today?: string; limit?: number },
): Promise<Task[]> {
  const today = options.today ?? localDate();
  const where = ["i.archived_at IS NULL"];
  const values: unknown[] = [today];
  if (options.view) where.push(VIEW_FILTERS[options.view]);
  if (options.projectId) {
    values.push(options.projectId);
    where.push(`t.project_id = $${values.length} AND t.parent_task_id IS NULL`);
  }
  if (options.parentTaskId) {
    values.push(options.parentTaskId);
    where.push(`t.parent_task_id = $${values.length}`);
  }
  if (options.contextId) {
    // Une casquette mère comprend ses sous-casquettes (Perso → Couple, Famille, Amis, Vacances).
    values.push(options.contextId);
    where.push(`(i.context_id = $${values.length} OR i.context_id IN (SELECT id FROM contexts WHERE parent_id = $${values.length}))`);
  }
  values.push(Math.min(Math.max(options.limit ?? 500, 1), 2000));
  const rows = await db.query<TaskRecord>(
    `${SELECT_TASK} WHERE ${where.join(" AND ")} AND $1::date IS NOT NULL
      ORDER BY t.position, i.created_at DESC
      LIMIT $${values.length}`,
    values,
  );
  const tasks = rows.rows.map((r) => toTask(r, today));
  return sortForView(tasks, options.view, Boolean(options.projectId || options.parentTaskId));
}

function sortForView(tasks: Task[], view: TaskView | undefined, manual: boolean): Task[] {
  const byTitle = (a: Task, b: Task) => a.title.localeCompare(b.title, "fr");
  if (manual) {
    // Projet ou sous-tâches : ouvertes d'abord, dans l'ordre manuel puis de création.
    return [...tasks].sort((a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status)) || a.position - b.position);
  }
  switch (view) {
    case "a-trier":
      return [...tasks].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    case "faites":
      return [...tasks].sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0));
    case "un-jour":
      return [...tasks].sort(byTitle);
    case "a-venir":
      return [...tasks].sort((a, b) => (a.dueOn ?? "").localeCompare(b.dueOn ?? "") || b.urgency - a.urgency);
    default:
      return [...tasks].sort((a, b) => b.urgency - a.urgency || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || byTitle(a, b));
  }
}

/** Nombre de tâches par vue (pastilles des onglets). */
export async function countTaskViews(db: Queryable, today = localDate()): Promise<Record<TaskView, number>> {
  const parts = (Object.keys(VIEW_FILTERS) as TaskView[]).map((view) => `count(*) FILTER (WHERE ${VIEW_FILTERS[view]})::int AS "${view}"`);
  const row = (
    await db.query<Record<TaskView, number>>(
      `SELECT ${parts.join(", ")} FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.archived_at IS NULL AND $1::date IS NOT NULL`,
      [today],
    )
  ).rows[0]!;
  return row;
}

/** Les trois priorités du jour (cockpit) : les tâches actives les plus urgentes. */
export async function topPriorities(db: Queryable, today = localDate(), count = 3): Promise<Task[]> {
  const candidates = await listTasks(db, { view: "contextes", today, limit: 2000 });
  return candidates.slice(0, count);
}

/** Tâches sans créneau, proposées à côté de l'agenda pour être glissées dans la semaine. */
export async function listSchedulableTasks(db: Queryable, today = localDate(), limit = 30): Promise<Task[]> {
  const tasks = await listTasks(db, { view: "contextes", today, limit: 2000 });
  const horizon = addDays(today, 14);
  return tasks.filter((t) => !t.plannedOn || t.plannedOn < today || t.plannedOn > horizon).slice(0, limit);
}

/**
 * Le carnet de l'agenda (17 décembre) : les tâches actives sans jour à venir
 * (jamais prévues, ou prévues un jour passé) et sans heure d'échéance. Les
 * sans-échéance d'abord, puis par échéance ; l'ordre d'urgence départage.
 */
export async function listUnscheduledTasks(db: Queryable, today = localDate(), limit = 100): Promise<Task[]> {
  const tasks = await listTasks(db, { view: "contextes", today, limit: 2000 });
  return tasks
    .filter((t) => (!t.plannedOn || t.plannedOn < today) && !t.dueTime)
    .sort((a, b) => Number(Boolean(a.dueOn)) - Number(Boolean(b.dueOn)) || (a.dueOn ?? "").localeCompare(b.dueOn ?? ""))
    .slice(0, limit);
}

/**
 * Tâches faites par semaine (lundi local), les `weeks` dernières semaines
 * jusqu'à celle de `today` comprise, semaines vides comprises : le graphique
 * de la vue « Faites ».
 */
export async function completedPerWeek(db: Queryable, today = localDate(), weeks = 8): Promise<{ week: string; count: number }[]> {
  const last = startOfWeek(today);
  const first = addDays(last, -7 * (weeks - 1));
  const rows = (
    await db.query<{ week: string; count: number }>(
      `SELECT date_trunc('week', t.completed_at AT TIME ZONE $3)::date::text AS week, count(*)::int AS count
         FROM tasks t JOIN items i ON i.id = t.item_id
        WHERE t.status = 'done' AND i.archived_at IS NULL AND t.completed_at >= $1 AND t.completed_at < $2
        GROUP BY 1`,
      [startOfLocalDay(first), startOfLocalDay(addDays(last, 7)), TIME_ZONE],
    )
  ).rows;
  const byWeek = new Map(rows.map((r) => [r.week, r.count]));
  return Array.from({ length: weeks }, (_, i) => addDays(first, 7 * i)).map((week) => ({ week, count: byWeek.get(week) ?? 0 }));
}

/**
 * Titres des tâches faites un jour donné, les plus récentes d'abord (journal
 * du soir, lot 5). `from` et `to` bornent la journée locale en instants.
 */
export async function listCompletedBetween(db: Queryable, from: Date, to: Date, limit = 10): Promise<string[]> {
  return (
    await db.query<{ title: string }>(
      `SELECT i.title FROM tasks t JOIN items i ON i.id = t.item_id
        WHERE t.status = 'done' AND t.completed_at >= $1 AND t.completed_at < $2 AND i.archived_at IS NULL
        ORDER BY t.completed_at DESC LIMIT $3`,
      [from, to, limit],
    )
  ).rows.map((r) => r.title);
}

/** Les chiffres des tâches (17 décembre, demande d'Alex) : en cours, en retard, faites, temps, par projet. */
export type TaskKpis = {
  open: number;
  overdue: number;
  doneWeek: number;
  doneMonth: number;
  /** Temps estimé de ce qui reste à faire (minutes, tâches qui ont une durée). */
  minutesOpen: number;
  projects: { id: string; title: string; open: number; done30: number; minutesOpen: number; minutesDone30: number }[];
};

export async function taskKpis(db: Queryable, today = localDate()): Promise<TaskKpis> {
  const monday = startOfWeek(today);
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const since30 = addDays(today, -30);
  const OPEN_SQL = `t.status IN ('inbox', 'todo', 'in_progress', 'waiting')`;
  const totals = (
    await db.query<{ open: number; overdue: number; done_week: number; done_month: number; minutes_open: number }>(
      `SELECT count(*) FILTER (WHERE ${OPEN_SQL})::int AS open,
              count(*) FILTER (WHERE ${OPEN_SQL} AND t.due_on < $1::date)::int AS overdue,
              count(*) FILTER (WHERE t.status = 'done' AND t.completed_at >= $2)::int AS done_week,
              count(*) FILTER (WHERE t.status = 'done' AND t.completed_at >= $3)::int AS done_month,
              coalesce(sum(t.estimate_minutes) FILTER (WHERE ${OPEN_SQL}), 0)::int AS minutes_open
         FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.archived_at IS NULL`,
      [today, startOfLocalDay(monday), startOfLocalDay(firstOfMonth)],
    )
  ).rows[0]!;
  const projects = (
    await db.query<{ id: string; title: string; open: number; done30: number; minutes_open: number; minutes_done30: number }>(
      `SELECT p.id, p.title,
              count(*) FILTER (WHERE ${OPEN_SQL})::int AS open,
              count(*) FILTER (WHERE t.status = 'done' AND t.completed_at >= $1)::int AS done30,
              coalesce(sum(t.estimate_minutes) FILTER (WHERE ${OPEN_SQL}), 0)::int AS minutes_open,
              coalesce(sum(t.estimate_minutes) FILTER (WHERE t.status = 'done' AND t.completed_at >= $1), 0)::int AS minutes_done30
         FROM tasks t JOIN items i ON i.id = t.item_id JOIN items p ON p.id = t.project_id
        WHERE i.archived_at IS NULL AND p.archived_at IS NULL
        GROUP BY p.id, p.title
       HAVING count(*) FILTER (WHERE ${OPEN_SQL}) > 0 OR count(*) FILTER (WHERE t.status = 'done' AND t.completed_at >= $1) > 0
        ORDER BY open DESC, done30 DESC, p.title
        LIMIT 10`,
      [startOfLocalDay(since30)],
    )
  ).rows;
  return {
    open: totals.open,
    overdue: totals.overdue,
    doneWeek: totals.done_week,
    doneMonth: totals.done_month,
    minutesOpen: totals.minutes_open,
    projects: projects.map((p) => ({
      id: p.id,
      title: p.title,
      open: p.open,
      done30: p.done30,
      minutesOpen: p.minutes_open,
      minutesDone30: p.minutes_done30,
    })),
  };
}

/**
 * Les tâches d'où viennent ces créneaux de l'agenda (lien « planned_in ») :
 * l'agenda les rend glissables vers le carnet (17 décembre).
 */
export async function tasksPlannedIn(db: Queryable, eventIds: readonly string[]): Promise<Map<string, string>> {
  if (!eventIds.length) return new Map();
  const rows = (
    await db.query<{ event_id: string; task_id: string }>(
      `SELECT l.to_item_id AS event_id, l.from_item_id AS task_id
         FROM item_links l JOIN tasks t ON t.item_id = l.from_item_id
        WHERE l.relation = 'planned_in' AND l.to_item_id = ANY($1::uuid[]) AND t.status NOT IN ('done', 'cancelled')`,
      [eventIds],
    )
  ).rows;
  return new Map(rows.map((r) => [r.event_id, r.task_id]));
}
