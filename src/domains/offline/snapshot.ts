import type { Queryable } from "../../lib/db";
import { addDays, localDate, startOfLocalDay } from "../../lib/time";
import { listOccurrences } from "../calendar/events";

/**
 * Ce que le navigateur garde pour travailler hors ligne (lot 19, ADR 0049) :
 * les tâches actives, l'agenda des 30 prochains jours, les notes récentes.
 * Rien d'autre (ni santé, ni mails, ni finances). Le navigateur le chiffre
 * avec une clé qu'il ne peut pas exporter.
 *
 * La VERSION d'un élément est sa date de modification, en microsecondes :
 * une modification faite hors ligne la porte, et le serveur refuse de
 * l'appliquer si l'élément a changé entre-temps (conflit montré à Alex).
 */
export const OFFLINE_DAYS = 30;
export const OFFLINE_NOTES = 100;
const NOTE_TEXT_MAX = 20_000;

/** La version d'un élément, telle que le serveur la compare : jamais un `Date` JavaScript, qui perd les microsecondes. */
export const VERSION_SQL = `(extract(epoch from i.updated_at) * 1000000)::bigint::text`;

export type OfflineTask = {
  id: string;
  title: string;
  status: string;
  dueOn: string | null;
  plannedOn: string | null;
  contextLabel: string | null;
  version: string;
};
export type OfflineEvent = { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null };
export type OfflineNote = { id: string; title: string; text: string; updatedAt: string; version: string };
export type OfflineSnapshot = {
  /** Instant de la photographie : « dernière synchro » à l'écran. */
  at: string;
  today: string;
  tasks: OfflineTask[];
  events: OfflineEvent[];
  notes: OfflineNote[];
  contexts: { id: string; label: string }[];
};

export async function offlineSnapshot(db: Queryable, now = new Date()): Promise<OfflineSnapshot> {
  const today = localDate(now);
  const [tasks, notes, contexts, occurrences] = await Promise.all([
    db.query<{
      id: string;
      title: string;
      status: string;
      due_on: string | null;
      planned_on: string | null;
      context_label: string | null;
      version: string;
    }>(
      `SELECT i.id, i.title, t.status, t.due_on::text, t.planned_on::text, c.label AS context_label, ${VERSION_SQL} AS version
         FROM tasks t JOIN items i ON i.id = t.item_id LEFT JOIN contexts c ON c.id = i.context_id
        WHERE i.archived_at IS NULL AND t.status NOT IN ('done', 'cancelled')
        ORDER BY t.due_on NULLS LAST, i.created_at DESC LIMIT 500`,
    ),
    db.query<{ id: string; title: string; text: string; updated_at: Date; version: string }>(
      `SELECT i.id, i.title, left(n.body_text, $1) AS text, i.updated_at, ${VERSION_SQL} AS version
         FROM notes n JOIN items i ON i.id = n.item_id
        WHERE i.archived_at IS NULL AND NOT n.is_template
        ORDER BY i.updated_at DESC LIMIT $2`,
      [NOTE_TEXT_MAX, OFFLINE_NOTES],
    ),
    db.query<{ id: string; label: string }>(`SELECT id, label FROM contexts WHERE archived_at IS NULL ORDER BY position, label`),
    listOccurrences(db, startOfLocalDay(today), startOfLocalDay(addDays(today, OFFLINE_DAYS))),
  ]);
  return {
    at: now.toISOString(),
    today,
    tasks: tasks.rows.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      dueOn: r.due_on,
      plannedOn: r.planned_on,
      contextLabel: r.context_label,
      version: r.version,
    })),
    events: occurrences
      .filter((o) => o.status !== "cancelled")
      .map((o) => ({
        id: o.eventId,
        title: o.title,
        start: o.start.toISOString(),
        end: o.end.toISOString(),
        allDay: o.allDay,
        location: o.location,
      })),
    notes: notes.rows.map((r) => ({ id: r.id, title: r.title, text: r.text, updatedAt: r.updated_at.toISOString(), version: r.version })),
    contexts: contexts.rows,
  };
}

/** La version actuelle d'un élément, verrouillée le temps de la transaction (`null` s'il n'existe plus). */
export async function lockedVersion(db: Queryable, itemId: string): Promise<string | null> {
  const row = (
    await db.query<{ version: string }>(
      `SELECT ${VERSION_SQL} AS version FROM items i WHERE i.id = $1 AND i.archived_at IS NULL FOR UPDATE`,
      [itemId],
    )
  ).rows[0];
  return row?.version ?? null;
}
