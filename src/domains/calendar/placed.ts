import type { Queryable } from "../../lib/db";
import { localDate, localTime, TIME_ZONE } from "../../lib/time";

/**
 * L'onglet « Dans l'agenda » du carnet (29/12/2026, demande d'Alex) : les tâches qui ont déjà leur place à partir
 * d'aujourd'hui, et où. Une tâche n'est qu'à un seul endroit : un créneau (événement relié), une période de flow,
 * ou un jour sans heure. Les tâches faites aujourd'hui restent visibles jusqu'au lendemain.
 */
export type PlacedTask = {
  id: string;
  title: string;
  contextLabel: string | null;
  contextColor: string | null;
  date: string;
  place: "slot" | "flow" | "day";
  /** Heure du créneau (HH:MM), sinon null. */
  time: string | null;
  flowLabel: string | null;
  done: boolean;
};

type Row = {
  id: string;
  title: string;
  context_label: string | null;
  context_color: string | null;
  date: string;
  status: string;
  flow_label: string | null;
  slot_start: Date | null;
};

/** Où est la tâche (pur) : le créneau l'emporte sur la période, la période sur le jour seul. */
export function placeOf(row: { slotStart: Date | null; flowLabel: string | null }): PlacedTask["place"] {
  return row.slotStart ? "slot" : row.flowLabel ? "flow" : "day";
}

export async function listPlacedTasks(db: Queryable, today = localDate(), limit = 100): Promise<PlacedTask[]> {
  const rows = (
    await db.query<Row>(
      `SELECT t.item_id AS id, i.title, c.label AS context_label, c.color AS context_color, t.planned_on::text AS date, t.status,
              fb.label AS flow_label,
              (SELECT min(e.starts_at)
                 FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id JOIN items ei ON ei.id = e.item_id
                WHERE l.from_item_id = t.item_id AND l.relation = 'planned_in' AND ei.archived_at IS NULL
                  AND NOT e.recurring AND NOT e.all_day AND e.sync_state <> 'pending_delete'
                  AND (e.starts_at AT TIME ZONE $2)::date = t.planned_on) AS slot_start
         FROM tasks t
         JOIN items i ON i.id = t.item_id
         LEFT JOIN contexts c ON c.id = i.context_id
         LEFT JOIN flow_tasks f ON f.task_item_id = t.item_id AND f.on_date = t.planned_on
         LEFT JOIN flow_blocks fb ON fb.id = f.flow_block_id AND fb.archived_at IS NULL
        WHERE i.archived_at IS NULL AND t.planned_on >= $1::date
          AND (t.status NOT IN ('done', 'cancelled') OR (t.status = 'done' AND t.planned_on = $1::date))
        ORDER BY t.planned_on, slot_start NULLS LAST, i.title
        LIMIT $3`,
      [today, TIME_ZONE, limit],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    date: r.date,
    place: placeOf({ slotStart: r.slot_start, flowLabel: r.flow_label }),
    time: r.slot_start ? localTime(r.slot_start) : null,
    flowLabel: r.slot_start ? null : r.flow_label,
    done: r.status === "done",
  }));
}

/** Les créneaux nés d'une tâche DÉJÀ faite (événement → tâche) : la grille les montre cochés, pas comme des rendez-vous. */
export async function doneTaskSlots(db: Queryable, eventIds: readonly string[]): Promise<Map<string, string>> {
  if (!eventIds.length) return new Map();
  const rows = (
    await db.query<{ event_id: string; task_id: string }>(
      `SELECT l.to_item_id AS event_id, l.from_item_id AS task_id
         FROM item_links l JOIN tasks t ON t.item_id = l.from_item_id
        WHERE l.relation = 'planned_in' AND l.to_item_id = ANY($1::uuid[]) AND t.status = 'done'`,
      [eventIds],
    )
  ).rows;
  return new Map(rows.map((r) => [r.event_id, r.task_id]));
}
