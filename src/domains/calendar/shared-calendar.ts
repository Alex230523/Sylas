import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";

/**
 * L'espace « Calendrier » des proches (lot 16, ADR 0046) : les événements des
 * calendriers qu'Alex choisit de partager, en lecture seule.
 *
 * Un proche voit le titre, le moment, le lieu et le nom du calendrier. Jamais
 * la description, les invités ni le reste de l'objet iCalendar, et rien d'un
 * calendrier qu'Alex n'a pas partagé. Toute lecture de l'espace passe par ce
 * fichier : c'est la liste des colonnes qui fait la barrière.
 */

export type SharingRow = { id: string; displayName: string; connectorLabel: string; shared: boolean };

/** Les calendriers d'Alex, et lesquels il partage (Réglages › Proches). */
export async function calendarsForSharing(db: Queryable): Promise<SharingRow[]> {
  return (
    await db.query<SharingRow>(
      `SELECT c.id, c.display_name AS "displayName", coalesce(k.label, c.connector_id) AS "connectorLabel", c.shared_with_members AS shared
         FROM calendars c LEFT JOIN connectors k ON k.id = c.connector_id
        WHERE c.removed_at IS NULL AND c.sync_enabled
        ORDER BY c.position, c.display_name`,
    )
  ).rows;
}

export const calendarShareSchema = z.object({ id: z.uuid(), shared: z.boolean() });

/** Partage (ou non) un calendrier avec les proches qui ont l'espace « Calendrier ». */
export async function setCalendarShared(
  db: Queryable,
  input: z.input<typeof calendarShareSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const data = calendarShareSchema.parse(input);
  await withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE calendars SET shared_with_members = $2 WHERE id = $1 AND removed_at IS NULL AND shared_with_members <> $2 RETURNING id`,
      [data.id, data.shared],
    );
    if (!updated.rowCount) {
      const exists = await client.query(`SELECT 1 FROM calendars WHERE id = $1 AND removed_at IS NULL`, [data.id]);
      if (!exists.rowCount) throw new AppError("NOT_FOUND", "calendrier introuvable");
      return;
    }
    await emitEvent(client, { type: "member.calendar_shared", actor, payload: { shared: data.shared } });
    await audit(client, { actor, action: "members.calendar_shared", target: data.id, details: { shared: data.shared }, ...meta });
  });
}

export type SharedOccurrence = {
  /** Jour à Bruxelles (AAAA-MM-JJ). */
  day: string;
  start: Date;
  end: Date;
  allDay: boolean;
  title: string;
  location: string | null;
  calendarName: string;
};

/** Les événements partagés qui touchent [start, end[, sans les annulés ni ceux qu'Alex retire. */
export async function listSharedOccurrences(db: Queryable, start: Date, end: Date): Promise<SharedOccurrence[]> {
  const rows = await db.query<{
    starts_at: Date;
    ends_at: Date;
    all_day: boolean;
    title: string;
    location: string | null;
    calendar_name: string;
  }>(
    `SELECT o.starts_at, o.ends_at, o.all_day, coalesce(o.title, i.title) AS title, e.location, cal.display_name AS calendar_name
       FROM calendar_occurrences o
       JOIN calendar_events e ON e.item_id = o.event_item_id
       JOIN items i ON i.id = e.item_id
       JOIN calendars cal ON cal.id = e.calendar_id
      WHERE cal.shared_with_members AND cal.sync_enabled AND cal.removed_at IS NULL
        AND o.starts_at < $2 AND (o.ends_at > $1 OR (o.ends_at = o.starts_at AND o.starts_at >= $1))
        AND i.archived_at IS NULL AND e.status <> 'cancelled' AND e.sync_state <> 'pending_delete'
      ORDER BY o.starts_at, o.all_day DESC, title
      LIMIT 500`,
    [start, end],
  );
  return rows.rows.map((r) => ({
    day: localDate(r.starts_at),
    start: r.starts_at,
    end: r.ends_at,
    allDay: r.all_day,
    title: r.title,
    location: r.location,
    calendarName: r.calendar_name,
  }));
}
