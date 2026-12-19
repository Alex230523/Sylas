import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";

/**
 * Suivi de la boîte d'envoi vers Apple Calendar (Réglages › Agenda) :
 * changements en attente, en échec ou en conflit récents, et « Réessayer ».
 */
export type OutboxEntry = {
  id: string;
  eventId: string;
  title: string;
  operation: "create" | "update" | "delete";
  status: "pending" | "done" | "conflict" | "failed";
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  processedAt: Date | null;
};

/** Changements qui demandent l'attention : en attente, en échec, ou en conflit depuis moins de 30 jours. */
export async function listOutboxAttention(db: Queryable, limit = 30): Promise<OutboxEntry[]> {
  const rows = await db.query<{
    id: string;
    event_item_id: string;
    title: string;
    operation: OutboxEntry["operation"];
    status: OutboxEntry["status"];
    attempts: number;
    last_error: string | null;
    created_at: Date;
    processed_at: Date | null;
  }>(
    `SELECT o.id::text, o.event_item_id, i.title, o.operation, o.status, o.attempts, o.last_error, o.created_at, o.processed_at
       FROM calendar_outbox o JOIN items i ON i.id = o.event_item_id
      WHERE o.status IN ('pending', 'failed') OR (o.status = 'conflict' AND o.processed_at > now() - interval '30 days')
      ORDER BY (o.status = 'failed') DESC, o.id DESC
      LIMIT $1`,
    [limit],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    eventId: r.event_item_id,
    title: r.title,
    operation: r.operation,
    status: r.status,
    attempts: r.attempts,
    lastError: r.last_error,
    createdAt: r.created_at,
    processedAt: r.processed_at,
  }));
}

/** Remet en attente un envoi passé « en échec » (après une panne d'iCloud, par exemple). */
export async function retryOutboxEntry(
  db: Queryable,
  id: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  if (!/^\d{1,18}$/.test(id)) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ event_item_id: string }>(
        `UPDATE calendar_outbox SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL
          WHERE id = $1 AND status = 'failed'
            AND NOT EXISTS (SELECT 1 FROM calendar_outbox other
                             WHERE other.event_item_id = calendar_outbox.event_item_id AND other.status = 'pending')
          RETURNING event_item_id`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "cet envoi n'est pas en échec (ou un autre changement attend déjà)");
    await audit(client, { actor, action: "calendar.change_retried", target: row.event_item_id, details: { outboxId: id }, ...meta });
  });
}

/** Nombre de changements en attente d'envoi (cockpit, en-tête de l'agenda). */
export async function pendingChangesCount(db: Queryable): Promise<{ pending: number; failed: number }> {
  const row = (
    await db.query<{ pending: number; failed: number }>(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'failed')::int AS failed
         FROM calendar_outbox WHERE status IN ('pending', 'failed')`,
    )
  ).rows[0]!;
  return row;
}

/**
 * Les événements, parmi ceux donnés, dont le dernier envoi vers Apple Calendar
 * est en échec ou en conflit de synchronisation (moins de 30 jours), ou dont
 * la suppression part. La proposition d'Aujourd'hui ne les déplace pas (plan
 * unique 16) : un nouvel horaire passerait par-dessus la décision qu'Alex doit
 * prendre dans Réglages › Agenda.
 */
export async function eventsWithSyncTrouble(db: Queryable, eventIds: readonly string[]): Promise<Set<string>> {
  if (!eventIds.length) return new Set();
  const rows = await db.query<{ event_item_id: string }>(
    `SELECT e.item_id AS event_item_id FROM calendar_events e
      WHERE e.item_id = ANY($1::uuid[])
        AND (e.sync_state = 'pending_delete' OR EXISTS (
          SELECT 1 FROM calendar_outbox o
           WHERE o.event_item_id = e.item_id
             AND (o.status = 'failed' OR (o.status = 'conflict' AND o.processed_at > now() - interval '30 days'))
             AND NOT EXISTS (SELECT 1 FROM calendar_outbox n WHERE n.event_item_id = o.event_item_id AND n.id > o.id)))`,
    [[...new Set(eventIds)]],
  );
  return new Set(rows.rows.map((r) => r.event_item_id));
}
