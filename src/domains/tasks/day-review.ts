import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";

/**
 * Point de fin de journée (29/12/2026, demande d'Alex) : les tâches prévues AUJOURD'HUI, faites ou non. Alex dit
 * pour chacune « faite » ou la reporte ; rien n'est reporté tout seul. Lecture seule, sans contenu sensible.
 */
export type DayReviewTask = {
  id: string;
  title: string;
  contextLabel: string | null;
  contextColor: string | null;
  done: boolean;
};

export async function listDayReview(db: Queryable, today = localDate()): Promise<DayReviewTask[]> {
  const rows = (
    await db.query<{ id: string; title: string; context_label: string | null; context_color: string | null; status: string }>(
      `SELECT t.item_id AS id, i.title, c.label AS context_label, c.color AS context_color, t.status
         FROM tasks t JOIN items i ON i.id = t.item_id LEFT JOIN contexts c ON c.id = i.context_id
        WHERE i.archived_at IS NULL AND t.planned_on = $1::date AND t.status <> 'cancelled'
        ORDER BY (t.status = 'done'), i.title
        LIMIT 50`,
      [today],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    done: r.status === "done",
  }));
}

/** Ce qui reste à confirmer (pur) : les tâches du jour pas encore faites. */
export function pendingReview(tasks: readonly DayReviewTask[]): DayReviewTask[] {
  return tasks.filter((t) => !t.done);
}

/** Le point s'affiche-t-il ? (pur) : règle allumée, heure passée, et au moins une tâche à confirmer. */
export function dayReviewDue(input: { enabled: boolean; at: string | null; nowTime: string; pending: number }): boolean {
  return input.enabled && input.at !== null && input.nowTime >= input.at && input.pending > 0;
}
