import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import type { Logger } from "../../lib/logger";
import { notify } from "../../lib/notifications/notifications";
import type { Task } from "../../../packages/contrat-sylas/contrat";

/**
 * « Fermer dans l'app » (méga hub) : SYLAS n'agit dans une application
 * qu'après la validation d'Alex — son clic sur le bouton, ou l'acceptation
 * d'une proposition de l'assistant. La fermeture passe par une boîte d'envoi
 * (hub_outbox) traitée par le connecteur de l'application, avec une clé
 * d'idempotence : un nouvel essai ne ferme jamais deux fois.
 */
const BACKOFF_MINUTES = [1, 5, 15, 60, 240];
export const MAX_CLOSE_ATTEMPTS = 5;

export async function requestTaskClose(
  db: Queryable,
  itemId: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  if (!z.uuid().safeParse(itemId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const task = (
      await client.query<{ connector_id: string; status: string; capabilities: string[] | null }>(
        `SELECT h.connector_id, h.status, c.config->'capabilities' AS capabilities
           FROM hub_tasks h JOIN connectors c ON c.id = h.connector_id WHERE h.item_id = $1 FOR UPDATE OF h`,
        [itemId],
      )
    ).rows[0];
    if (!task) throw new AppError("NOT_FOUND");
    if (task.status === "done" || task.status === "cancelled")
      throw new AppError("CONFLICT", "cette tâche est déjà fermée dans l'application");
    if (task.capabilities && !task.capabilities.includes("close_task")) {
      throw new AppError("CONFLICT", "cette application ne permet pas encore de fermer une tâche depuis SYLAS");
    }
    const inserted = await client.query(
      `INSERT INTO hub_outbox (connector_id, operation, item_id) VALUES ($1, 'close_task', $2)
       ON CONFLICT (item_id) WHERE status = 'pending' DO NOTHING`,
      [task.connector_id, itemId],
    );
    if (!inserted.rowCount) return;
    await client.query(`UPDATE hub_tasks SET close_requested_at = now() WHERE item_id = $1`, [itemId]);
    await emitEvent(client, { type: "hub.task_close_requested", actor, itemId, payload: { connectorId: task.connector_id } });
    await audit(client, {
      actor,
      action: "hub.task_close_requested",
      target: itemId,
      details: { connectorId: task.connector_id },
      ...meta,
    });
  });
}

/** Étape `push` du connecteur d'une application : envoie les fermetures en attente. */
export async function pushHubOutbox(
  pool: Pool,
  connectorId: string,
  closeTask: (remoteId: string, requestId: string) => Promise<Task | null>,
  options: { actor: Actor; logger?: Logger; now?: Date },
): Promise<{ pushed: number; failed: number }> {
  const due = (
    await pool.query<{ id: string; item_id: string; remote_id: string; request_id: string; attempts: number }>(
      `SELECT o.id::text, o.item_id, h.remote_id, o.request_id, o.attempts
         FROM hub_outbox o JOIN hub_tasks h ON h.item_id = o.item_id
        WHERE o.connector_id = $1 AND o.status = 'pending' AND o.next_attempt_at <= coalesce($2::timestamptz, now())
        ORDER BY o.id LIMIT 20`,
      [connectorId, options.now ?? null],
    )
  ).rows;
  let pushed = 0;
  let failed = 0;
  for (const entry of due) {
    try {
      const task = await closeTask(entry.remote_id, entry.request_id);
      await withTransaction(pool, async (client) => {
        await client.query(`UPDATE hub_outbox SET status = $2, done_at = now(), last_error = $3 WHERE id = $1`, [
          entry.id,
          task ? "done" : "failed",
          task ? null : "tâche inconnue de l'application",
        ]);
        if (!task) {
          await client.query(`UPDATE hub_tasks SET close_requested_at = NULL WHERE item_id = $1`, [entry.item_id]);
          return;
        }
        await client.query(`UPDATE hub_tasks SET status = $2, remote_updated_at = $3, close_requested_at = NULL WHERE item_id = $1`, [
          entry.item_id,
          task.status,
          new Date(task.updatedAt),
        ]);
        await emitEvent(client, { type: "hub.task_closed", actor: options.actor, itemId: entry.item_id, payload: { connectorId } });
      });
      if (task) pushed++;
      else failed++;
    } catch (error) {
      if (error instanceof Error && error.name === "ConnectorAuthError") throw error;
      failed++;
      const attempts = entry.attempts + 1;
      const final = attempts >= MAX_CLOSE_ATTEMPTS;
      options.logger?.warn("méga hub : fermeture en échec", { connectorId, attempts });
      await withTransaction(pool, async (client) => {
        await client.query(
          `UPDATE hub_outbox SET attempts = $2, last_error = $3, status = CASE WHEN $4 THEN 'failed' ELSE 'pending' END,
             next_attempt_at = coalesce($5::timestamptz, now()) + make_interval(mins => $6)
           WHERE id = $1`,
          [
            entry.id,
            attempts,
            (error instanceof Error ? error.message : String(error)).slice(0, 300),
            final,
            options.now ?? null,
            BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length) - 1],
          ],
        );
        if (!final) return;
        await client.query(`UPDATE hub_tasks SET close_requested_at = NULL WHERE item_id = $1`, [entry.item_id]);
        await emitEvent(client, {
          type: "hub.task_close_failed",
          actor: options.actor,
          itemId: entry.item_id,
          payload: { connectorId, attempts },
        });
        await notify(client, {
          level: "warning",
          title: "Tâche non fermée dans l'application",
          body: "Après plusieurs essais, l'application n'a pas accepté la fermeture. Réessaie depuis le méga hub.",
          href: "/hub",
          itemId: entry.item_id,
          source: options.actor,
          dedupeKey: `hub-close-failed-${entry.item_id}`,
        });
      });
    }
  }
  return { pushed, failed };
}
