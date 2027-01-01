import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { emitEvent } from "../lib/events/events";
import { linkItems, unlinkItems } from "../lib/items/links";
import { localDate } from "../lib/time";
import { createLocalEvent, getCalendarEvent, updateLocalEvent, type CalendarEvent } from "../domains/calendar/events";
import { archiveTask, createTask, getTask, type Task } from "../domains/tasks/tasks";
import { planTaskSchema } from "./plan-task";
import type { z } from "zod";

/**
 * Changer un bloc de l'agenda de nature (demande d'Alex du 30/12/2026) : un
 * événement devient une tâche, une tâche devient un événement.
 *
 * Dans SYLAS, une tâche placée dans l'agenda est déjà une tâche ET son
 * créneau, un événement relié par « Planifiée dans » (plan-task.ts). Changer
 * de nature ne détruit donc rien :
 *
 * - événement → tâche : l'événement reste où il est (même créneau, même
 *   entrée dans Apple Calendar, mêmes liens : liste de courses, habitude,
 *   personnes, tâches liées) et devient le créneau d'une tâche neuve, qui
 *   reprend son titre, ses notes, sa casquette et sa durée. Le bloc gagne sa
 *   case à cocher ;
 * - tâche → événement : le créneau de la tâche redevient un événement
 *   ordinaire ; la tâche est archivée (jamais supprimée) et l'événement garde
 *   un lien « Créé depuis » vers elle, où restent son projet et ses liens.
 *   Une tâche sans créneau demande d'abord un jour et une heure.
 *
 * Ne se transforment pas, pour ne rien casser : une série répétée, une
 * journée entière, un calendrier en lecture seule, le rendez-vous d'une
 * séance de sport ou d'un objectif de course (son lien avec Sport serait
 * perdu), une tâche répétée, une tâche qui a encore des sous-tâches ouvertes.
 * Tout ou rien, dans une transaction.
 */
export type EventNature =
  { kind: "task"; taskId: string } | { kind: "event"; convertible: true } | { kind: "event"; convertible: false; reason: string };

/** Ce qu'est un événement aujourd'hui : le créneau d'une tâche, ou un événement (transformable ou non, et pourquoi). */
export async function eventNature(db: Queryable, eventId: string): Promise<EventNature> {
  const event = await getCalendarEvent(db, eventId);
  if (!event) throw new AppError("NOT_FOUND", "événement introuvable");
  const sources = (
    await db.query<{ id: string; is_task: boolean }>(
      `SELECT l.from_item_id AS id, (t.item_id IS NOT NULL) AS is_task
         FROM item_links l
         JOIN items i ON i.id = l.from_item_id
         LEFT JOIN tasks t ON t.item_id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'planned_in' AND i.archived_at IS NULL
        ORDER BY l.created_at`,
      [eventId],
    )
  ).rows;
  const task = sources.find((source) => source.is_task);
  if (task) return { kind: "task", taskId: task.id };
  if (sources.length > 0) {
    return {
      kind: "event",
      convertible: false,
      reason: "Ce rendez-vous porte une séance de sport ou un objectif : il garde son lien avec Sport.",
    };
  }
  if (event.recurring) return { kind: "event", convertible: false, reason: "Une série répétée ne se transforme pas en tâche." };
  if (event.allDay)
    return { kind: "event", convertible: false, reason: "Une journée entière ne se transforme pas en tâche : elle n'a pas de créneau." };
  if (!event.writable) return { kind: "event", convertible: false, reason: "Ce calendrier est en lecture seule." };
  return { kind: "event", convertible: true };
}

/** Un événement devient une tâche : il reste en place et devient son créneau. */
export async function eventToTask(db: Queryable, eventId: string, actor: Actor): Promise<{ task: Task; event: CalendarEvent }> {
  return withTransaction(db, async (client) => {
    const nature = await eventNature(client, eventId);
    if (nature.kind === "task") throw new AppError("CONFLICT", "ce bloc est déjà une tâche");
    if (!nature.convertible) throw new AppError("CONFLICT", nature.reason);
    const event = (await getCalendarEvent(client, eventId))!;
    const minutes = Math.round((event.end.getTime() - event.start.getTime()) / 60_000);
    const task = await createTask(
      client,
      {
        title: event.title,
        notes: event.notes,
        contextId: event.contextId,
        status: "todo",
        plannedOn: localDate(event.start),
        estimateMinutes: Math.min(1440, Math.max(1, minutes)),
      },
      actor,
    );
    await linkItems(client, { fromItemId: task.id, toItemId: event.id, relation: "planned_in" }, actor);
    await emitEvent(client, { type: "calendar.event_became_task", actor, itemId: event.id, payload: { taskId: task.id } });
    return { task, event };
  });
}

/**
 * Une tâche devient un événement. Avec un créneau : il redevient un événement
 * ordinaire. Sans créneau : `slot` (jour, heure, durée) est obligatoire.
 */
export async function taskToEvent(
  db: Queryable,
  taskId: string,
  slot: z.input<typeof planTaskSchema> | null | undefined,
  actor: Actor,
  now = new Date(),
): Promise<{ event: CalendarEvent; archivedTaskId: string }> {
  return withTransaction(db, async (client) => {
    const task = await getTask(client, taskId);
    if (!task) throw new AppError("NOT_FOUND");
    if (task.status === "done" || task.status === "cancelled") throw new AppError("CONFLICT", "cette tâche est déjà terminée");
    if (task.recurrence) throw new AppError("CONFLICT", "une tâche répétée ne se transforme pas en événement");
    if (task.subtasksOpen > 0) {
      throw new AppError("CONFLICT", "cette tâche a encore des sous-tâches ouvertes : elles seraient archivées avec elle");
    }
    // Le créneau à reprendre : le prochain à venir, sinon le plus récent. Jamais une série, jamais un créneau déjà en cours de suppression.
    const current = (
      await client.query<{ link_id: string; event_id: string }>(
        `SELECT l.id AS link_id, e.item_id AS event_id
           FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id JOIN items i ON i.id = e.item_id
          WHERE l.from_item_id = $1 AND l.relation = 'planned_in' AND i.archived_at IS NULL
            AND NOT e.recurring AND e.sync_state <> 'pending_delete'
          ORDER BY (e.starts_at >= $2) DESC, abs(extract(epoch FROM e.starts_at - $2))
          LIMIT 1`,
        [task.id, now],
      )
    ).rows[0];

    let event: CalendarEvent;
    if (current) {
      await unlinkItems(client, current.link_id, actor);
      const existing = (await getCalendarEvent(client, current.event_id))!;
      // Les notes de la tâche suivent si l'événement n'en a pas : rien n'est écrasé.
      event = !existing.notes && task.notes ? await updateLocalEvent(client, existing.id, { notes: task.notes }, actor) : existing;
    } else {
      if (!slot) throw new AppError("INVALID_INPUT", "choisis un jour et une heure : cette tâche n'a pas de créneau");
      const parsed = planTaskSchema.parse(slot);
      event = await createLocalEvent(
        client,
        {
          calendarId: parsed.calendarId,
          contextId: task.contextId,
          title: task.title,
          notes: task.notes,
          startDate: parsed.date,
          startTime: parsed.time,
          durationMinutes: parsed.durationMinutes ?? task.estimateMinutes ?? 30,
        },
        actor,
      );
    }
    const inFlow = await client.query(`DELETE FROM flow_tasks WHERE task_item_id = $1`, [task.id]);
    if (inFlow.rowCount) await emitEvent(client, { type: "flow.task_removed", actor, itemId: task.id, payload: {} });
    // La tâche n'est pas supprimée : archivée, et l'événement dit d'où il vient (son projet et ses liens restent sur elle).
    await linkItems(client, { fromItemId: event.id, toItemId: task.id, relation: "created_from" }, actor);
    await archiveTask(client, task.id, actor);
    await emitEvent(client, { type: "calendar.task_became_event", actor, itemId: event.id, payload: { taskId: task.id } });
    return { event, archivedTaskId: task.id };
  });
}
