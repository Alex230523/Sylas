import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { linkItems } from "../lib/items/links";
import { isLocalDate, localDate, localTime, zonedTimeToInstant } from "../lib/time";
import { createLocalEvent, deleteLocalEvent, updateLocalEvent, type CalendarEvent } from "../domains/calendar/events";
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

/** Foyer, ou une sous-casquette du foyer : le ménage, l'entretien, les courses. */
async function isHouseholdContext(db: Queryable, contextId: string | null): Promise<boolean> {
  if (!contextId) return false;
  if (contextId === "foyer") return true;
  return Boolean((await db.query(`SELECT 1 FROM contexts WHERE id = $1 AND parent_id = 'foyer'`, [contextId])).rowCount);
}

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
    // Une tâche du foyer (ménage, entretien, courses) reste UNE tâche avec UN créneau : la replanifier déplace son
    // créneau à venir au lieu d'en ajouter un second (plan unique 03). Une tâche de projet peut en avoir plusieurs.
    if (await isHouseholdContext(client, task.contextId)) {
      const current = (
        await client.query<{ id: string; starts_at: Date; ends_at: Date }>(
          `SELECT e.item_id AS id, e.starts_at, e.ends_at
             FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id JOIN items i ON i.id = e.item_id
            WHERE l.from_item_id = $1 AND l.relation = 'planned_in' AND e.starts_at >= now() AND i.archived_at IS NULL
              AND NOT e.recurring AND NOT e.all_day AND e.sync_state <> 'pending_delete'
            ORDER BY e.starts_at LIMIT 1`,
          [task.id],
        )
      ).rows[0];
      if (current) {
        const minutes = slot.durationMinutes ?? Math.max(5, Math.round((current.ends_at.getTime() - current.starts_at.getTime()) / 60_000));
        const end = new Date(zonedTimeToInstant(slot.date, slot.time).getTime() + minutes * 60_000);
        const event = await updateLocalEvent(
          client,
          current.id,
          { startDate: slot.date, startTime: slot.time, endDate: localDate(end), endTime: localTime(end) },
          actor,
        );
        const updated = await updateTask(client, task.id, { plannedOn: slot.date }, actor);
        return { task: updated, event };
      }
    }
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

/**
 * Point de fin de journée (29/12/2026) : une tâche pas faite est reportée à un autre jour. Elle garde sa durée et
 * sa casquette, quitte sa période de flow (qui valait pour l'ancien jour) et perd ses créneaux à venir : elle
 * redevient « à faire ce jour-là », à replacer si Alex veut une heure. Un créneau passé reste.
 */
export const moveTaskDaySchema = z.object({ date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ") });

export async function moveTaskToDay(
  db: Queryable,
  taskId: string,
  input: z.input<typeof moveTaskDaySchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ task: Task; slotsRemoved: number }> {
  const { date } = moveTaskDaySchema.parse(input);
  return withTransaction(db, async (client) => {
    const task = await getTask(client, taskId);
    if (!task) throw new AppError("NOT_FOUND");
    if (task.status === "done" || task.status === "cancelled") throw new AppError("CONFLICT", "cette tâche est déjà terminée");
    if (date < localDate(now)) throw new AppError("INVALID_INPUT", "ce jour est déjà passé");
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
    const updated = await updateTask(client, taskId, { plannedOn: date }, actor);
    return { task: updated, slotsRemoved: slots.length };
  });
}
