import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";

/**
 * Suivi de la boîte d'envoi vers les contacts iCloud (Réglages › Contacts) :
 * changements en attente, en échec ou en conflit récents, et « Réessayer ».
 */
export type ContactOutboxEntry = {
  id: string;
  personId: string;
  name: string;
  operation: "create" | "update" | "delete";
  status: "pending" | "done" | "conflict" | "failed";
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  processedAt: Date | null;
};

export async function listContactOutboxAttention(db: Queryable, limit = 30): Promise<ContactOutboxEntry[]> {
  const rows = await db.query<{
    id: string;
    person_item_id: string;
    title: string;
    operation: ContactOutboxEntry["operation"];
    status: ContactOutboxEntry["status"];
    attempts: number;
    last_error: string | null;
    created_at: Date;
    processed_at: Date | null;
  }>(
    `SELECT o.id::text, o.person_item_id, i.title, o.operation, o.status, o.attempts, o.last_error, o.created_at, o.processed_at
       FROM crm_contact_outbox o JOIN items i ON i.id = o.person_item_id
      WHERE o.status IN ('pending', 'failed') OR (o.status = 'conflict' AND o.processed_at > now() - interval '30 days')
      ORDER BY (o.status = 'failed') DESC, o.id DESC
      LIMIT $1`,
    [limit],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    personId: r.person_item_id,
    name: r.title,
    operation: r.operation,
    status: r.status,
    attempts: r.attempts,
    lastError: r.last_error,
    createdAt: r.created_at,
    processedAt: r.processed_at,
  }));
}

/** Remet en attente un envoi passé « en échec ». */
export async function retryContactOutboxEntry(
  db: Queryable,
  id: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  if (!/^\d{1,18}$/.test(id)) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ person_item_id: string }>(
        `UPDATE crm_contact_outbox SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL
          WHERE id = $1 AND status = 'failed'
            AND NOT EXISTS (SELECT 1 FROM crm_contact_outbox other
                             WHERE other.person_item_id = crm_contact_outbox.person_item_id AND other.status = 'pending')
          RETURNING person_item_id`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "cet envoi n'est pas en échec (ou un autre changement attend déjà)");
    await audit(client, { actor, action: "crm.change_retried", target: row.person_item_id, details: { outboxId: id }, ...meta });
  });
}
