import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { daysBetween, localDate } from "../../lib/time";
import { occurrenceOnOrAfter } from "./recurrence";
import { describeRecurrence } from "./recurrence-rules";
import { createTask, localDateSchema, recurrenceSchema } from "./tasks";

/**
 * Échéances récurrentes : obligations datées qui reviennent (AG et comptes
 * annuels des ASBL, registre UBO, assurances, licences, impôts, carte
 * d'identité). Pour chacune, SYLAS crée UNE tâche `leadDays` jours avant
 * l'échéance, puis recommence pour l'échéance suivante.
 *
 * SYLAS n'invente aucune date légale : Alex saisit la première échéance et
 * le rythme ; les suggestions de l'écran ne proposent que des intitulés.
 */
export const DEADLINE_SUGGESTIONS = [
  "Assemblée générale de l'ASBL",
  "Dépôt des comptes annuels de l'ASBL",
  "Confirmation du registre UBO",
  "Renouvellement des assurances",
  "Licences de la saison (Sportéa, BPCF)",
  "Déclaration d'impôts",
  "Renouvellement de la carte d'identité",
] as const;

export type RecurringDeadline = {
  id: string;
  title: string;
  notes: string | null;
  contextId: string | null;
  categoryId: string | null;
  firstDueOn: string;
  recurrence: string;
  recurrenceLabel: string;
  leadDays: number;
  importance: number;
  enabled: boolean;
  /** Prochaine échéance (aujourd'hui compris), ou null si la règle ne donne plus de date. */
  nextDueOn: string | null;
};

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const deadlineInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(2000).nullish(),
  contextId: slug.nullish(),
  categoryId: slug.nullish(),
  firstDueOn: localDateSchema,
  recurrence: recurrenceSchema,
  leadDays: z.number().int().min(0).max(365).default(21),
  importance: z.number().int().min(1).max(4).default(3),
  enabled: z.boolean().default(true),
});

type DeadlineRecord = {
  id: string;
  title: string;
  notes: string | null;
  context_id: string | null;
  category_id: string | null;
  first_due_on: string;
  recurrence: string;
  lead_days: number;
  importance: number;
  enabled: boolean;
};

function toDeadline(r: DeadlineRecord, today: string): RecurringDeadline {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    contextId: r.context_id,
    categoryId: r.category_id,
    firstDueOn: r.first_due_on,
    recurrence: r.recurrence,
    recurrenceLabel: describeRecurrence(r.recurrence),
    leadDays: r.lead_days,
    importance: r.importance,
    enabled: r.enabled,
    nextDueOn: occurrenceOnOrAfter(r.recurrence, r.first_due_on, today),
  };
}

const COLUMNS = "id, title, notes, context_id, category_id, first_due_on, recurrence, lead_days, importance, enabled";

export async function listDeadlines(db: Queryable, today = localDate()): Promise<RecurringDeadline[]> {
  const rows = await db.query<DeadlineRecord>(`SELECT ${COLUMNS} FROM recurring_deadlines ORDER BY title`);
  return rows.rows.map((r) => toDeadline(r, today)).sort((a, b) => (a.nextDueOn ?? "9999").localeCompare(b.nextDueOn ?? "9999"));
}

async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "contexte ou catégorie introuvable");
    throw error;
  }
}

/** Crée (`id` absent) ou remplace une échéance récurrente. */
export async function saveDeadline(
  db: Queryable,
  id: string | null,
  input: z.input<typeof deadlineInputSchema>,
  actor: Actor,
): Promise<RecurringDeadline> {
  const d = deadlineInputSchema.parse(input);
  const values = [
    d.title,
    d.notes ?? null,
    d.contextId ?? null,
    d.categoryId ?? null,
    d.firstDueOn,
    d.recurrence,
    d.leadDays,
    d.importance,
    d.enabled,
  ];
  return withTransaction(db, async (client) => {
    const row = await guard(async () =>
      id
        ? (
            await client.query<DeadlineRecord>(
              `UPDATE recurring_deadlines SET title = $2, notes = $3, context_id = $4, category_id = $5, first_due_on = $6,
                      recurrence = $7, lead_days = $8, importance = $9, enabled = $10
                WHERE id = $1 RETURNING ${COLUMNS}`,
              [id, ...values],
            )
          ).rows[0]
        : (
            await client.query<DeadlineRecord>(
              `INSERT INTO recurring_deadlines (title, notes, context_id, category_id, first_due_on, recurrence, lead_days, importance, enabled)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${COLUMNS}`,
              values,
            )
          ).rows[0],
    );
    if (!row) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "deadline.changed", actor, payload: { deadlineId: row.id, action: id ? "updated" : "created" } });
    return toDeadline(row, localDate());
  });
}

export async function deleteDeadline(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`DELETE FROM recurring_deadlines WHERE id = $1`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "deadline.changed", actor, payload: { deadlineId: id, action: "deleted" } });
  });
}

/** Échéances entrées dans leur délai de préparation (avec ou sans tâche déjà créée). */
async function dueDeadlines(db: Queryable, today: string): Promise<{ deadline: DeadlineRecord; dueOn: string }[]> {
  const deadlines = (await db.query<DeadlineRecord>(`SELECT ${COLUMNS} FROM recurring_deadlines WHERE enabled`)).rows;
  const due: { deadline: DeadlineRecord; dueOn: string }[] = [];
  for (const deadline of deadlines) {
    const dueOn = occurrenceOnOrAfter(deadline.recurrence, deadline.first_due_on, today);
    if (dueOn && daysBetween(today, dueOn) <= deadline.lead_days) due.push({ deadline, dueOn });
  }
  return due;
}

/** Ce que l'automatisation créerait maintenant, sans rien créer (bouton « Tester »). */
export async function pendingDeadlineTasks(db: Queryable, today = localDate()): Promise<{ title: string; dueOn: string }[]> {
  const pending: { title: string; dueOn: string }[] = [];
  for (const { deadline, dueOn } of await dueDeadlines(db, today)) {
    const done = await db.query(`SELECT 1 FROM recurring_deadline_tasks WHERE deadline_id = $1 AND due_on = $2`, [deadline.id, dueOn]);
    if (!done.rowCount) pending.push({ title: deadline.title, dueOn });
  }
  return pending;
}

/**
 * Tâche du worker (quotidienne) : crée les tâches des échéances qui entrent
 * dans leur délai de préparation. Idempotent : une échéance donnée (même
 * date) ne crée jamais deux tâches, même après une panne ou un rejeu.
 */
export async function generateDeadlineTasks(db: Queryable, actor: Actor, today = localDate()): Promise<number> {
  let created = 0;
  for (const { deadline, dueOn } of await dueDeadlines(db, today)) {
    created += await withTransaction(db, async (client) => {
      const claimed = await client.query(
        `INSERT INTO recurring_deadline_tasks (deadline_id, due_on) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [deadline.id, dueOn],
      );
      if (!claimed.rowCount) return 0;
      const task = await createTask(
        client,
        {
          title: deadline.title,
          notes: deadline.notes,
          contextId: deadline.context_id,
          categoryId: deadline.category_id,
          importance: deadline.importance,
          dueOn,
          status: "todo",
        },
        actor,
      );
      await client.query(`UPDATE recurring_deadline_tasks SET task_item_id = $3 WHERE deadline_id = $1 AND due_on = $2`, [
        deadline.id,
        dueOn,
        task.id,
      ]);
      await emitEvent(client, {
        type: "automation.deadline_task_created",
        actor,
        itemId: task.id,
        payload: { deadlineId: deadline.id, dueOn },
      });
      return 1;
    });
  }
  return created;
}

/**
 * Plan unique 33 : parmi ces tâches, celles qu'une échéance récurrente a créées (renouvellement d'un
 * domaine, d'une assurance…). La fenêtre d'un projet les présente comme des rappels, liés à leur règle.
 */
export async function tasksFromDeadlines(db: Queryable, taskIds: readonly string[]): Promise<Set<string>> {
  if (!taskIds.length) return new Set();
  const rows = await db.query<{ task_item_id: string }>(
    `SELECT task_item_id FROM recurring_deadline_tasks WHERE task_item_id = ANY($1::uuid[])`,
    [taskIds],
  );
  return new Set(rows.rows.map((r) => r.task_item_id));
}
