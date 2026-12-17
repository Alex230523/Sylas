import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { linkItems } from "../../lib/items/links";
import { createTask, type Task, type TaskInput } from "./tasks";

/**
 * Une tâche composée d'un coup (17 décembre, demande d'Alex) : avec les
 * personnes qu'elle demande (des fiches de Contacts, reliées « Concerne ») et
 * ses sous-tâches, chacune avec sa date, sa durée et ses personnes. Rien n'est
 * obligatoire hors le titre ; tout s'écrit ou rien, dans une transaction.
 * La tâche est faite quand toutes ses sous-tâches le sont (tasks.ts).
 */
const person = z.uuid();
export const subtaskDraftSchema = z.object({
  title: z.string().trim().min(1).max(500),
  dueOn: localDaySchema.nullish(),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish(),
  estimateMinutes: z.number().int().min(1).max(1440).nullish(),
  people: z.array(person).max(10).default([]),
});
export const composeExtrasSchema = z.object({
  people: z.array(person).max(10).default([]),
  subtasks: z.array(subtaskDraftSchema).max(30).default([]),
});
export type ComposeExtras = z.input<typeof composeExtrasSchema>;

/** Relie la tâche aux personnes ; une fiche qui n'est pas une personne est refusée. */
async function linkPeople(db: Queryable, taskId: string, people: readonly string[], actor: Actor): Promise<void> {
  if (!people.length) return;
  const found = (
    await db.query<{ id: string }>(`SELECT id FROM items WHERE id = ANY($1::uuid[]) AND kind = 'person' AND archived_at IS NULL`, [
      [...new Set(people)],
    ])
  ).rows.map((r) => r.id);
  if (found.length !== new Set(people).size) throw new AppError("INVALID_INPUT", "une personne choisie n'existe plus dans Contacts");
  for (const id of found) await linkItems(db, { fromItemId: taskId, toItemId: id, relation: "involves" }, actor);
}

export async function composeTask(db: Queryable, input: TaskInput, extras: ComposeExtras, actor: Actor): Promise<Task> {
  const { people, subtasks } = composeExtrasSchema.parse(extras);
  return withTransaction(db, async (client) => {
    const task = await createTask(client, input, actor);
    await linkPeople(client, task.id, people, actor);
    for (const sub of subtasks) {
      const child = await createTask(
        client,
        {
          title: sub.title,
          parentTaskId: task.id,
          status: input.status === "inbox" ? "inbox" : "todo",
          dueOn: sub.dueOn ?? null,
          dueTime: sub.dueOn ? (sub.dueTime ?? null) : null,
          estimateMinutes: sub.estimateMinutes ?? null,
        },
        actor,
      );
      await linkPeople(client, child.id, sub.people, actor);
    }
    return task;
  });
}
