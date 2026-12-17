import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { linkItems } from "../lib/items/links";
import { isLocalDate } from "../lib/time";
import { createLocalEvent, deleteLocalEvent, type CalendarEvent } from "../domains/calendar/events";
import { emitEvent } from "../lib/events/events";
import { getTask, updateTask, type Task } from "../domains/tasks/tasks";

/**
 * « Glisser une tâche dans un créneau » (cahier des charges Agenda).
 *
 * Crée un événement (qui partira vers Apple Calendar), le relie à la tâche
 * (« Planifiée dans » / « Créneau de ») et note le jour dans la tâche
 * (« à faire le »). Tout ou rien, dans une transaction. Déclenché par une
 * action d'Alex (glisser-déposer ou bouton « Planifier ») : c'est sa validation.
 */
export const planTaskSchema = z.object({
  date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM"),
  durationMinutes: z.number().int().min(5).max(720).nullish(),
  calendarId: z.uuid().nullish(),
});

export async function planTaskInCalendar(
  db: Queryable,
  taskId: string,
  input: z.input<typeof planTaskSchema>,
  actor: Actor,
): Promise<{ task: Task; event: CalendarEvent }> {
  const slot = planTaskSchema.parse(input);
  return withTransaction(db, async (client) => {
    const task = await getTask(client, taskId);
    if (!task) throw new AppError("NOT_FOUND");
    if (task.status === "done" || task.status === "cancelled") throw new AppError("CONFLICT", "cette tâche est déjà terminée");
    const event = await createLocalEvent(
      client,
      {
        calendarId: slot.calendarId,
        contextId: task.contextId,
        title: task.title,
        notes: task.notes,
        startDate: slot.date,
        startTime: slot.time,
        durationMinutes: slot.durationMinutes ?? task.estimateMinutes ?? 30,
      },
      actor,
    );
    await linkItems(client, { fromItemId: task.id, toItemId: event.id, relation: "planned_in" }, actor);
    const updated = await updateTask(
      client,
      task.id,
      { plannedOn: slot.date, ...(task.status === "inbox" || task.status === "someday" ? { status: "todo" as const } : {}) },
      actor,
    );
    return { task: updated, event };
  });
}

/**
 * Le geste inverse (17 décembre, demande d'Alex) : une tâche glissée de la
 * semaine vers le carnet y retourne. Elle perd son jour, quitte sa période de
 * flow, et ses créneaux À VENIR sont supprimés (dans SYLAS tout de suite,
 * puis dans Apple Calendar). Un créneau passé reste : c'est l'histoire de la
 * semaine. Une série répétée n'est jamais touchée : elle n'est pas née d'une
 * tâche. Tout ou rien, dans une transaction.
 */
export async function unplanTask(
  db: Queryable,
  taskId: string,
  actor: Actor,
  now = new Date(),
): Promise<{ task: Task; slotsRemoved: number }> {
  return withTransaction(db, async (client) => {
    const task = await getTask(client, taskId);
    if (!task) throw new AppError("NOT_FOUND");
    const inFlow = await client.query(`DELETE FROM flow_tasks WHERE task_item_id = $1`, [taskId]);
    if (inFlow.rowCount) await emitEvent(client, { type: "flow.task_removed", actor, itemId: taskId, payload: {} });
    const slots = (
      await client.query<{ id: string }>(
        `SELECT e.item_id AS id FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id
          WHERE l.from_item_id = $1 AND l.relation = 'planned_in' AND e.starts_at >= $2
            AND NOT e.recurring AND e.sync_state <> 'pending_delete'`,
        [taskId, now],
      )
    ).rows;
    for (const slot of slots) await deleteLocalEvent(client, slot.id, actor);
    const updated = await updateTask(client, taskId, { plannedOn: null }, actor);
    return { task: updated, slotsRemoved: slots.length };
  });
}
