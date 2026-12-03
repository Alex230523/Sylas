import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { addDays } from "../../lib/time";
import { createTaskLinkedTo, isClosed, setTaskStatus } from "../tasks/tasks";
import { formatCents } from "./format";

/**
 * Avances (lot 4) : une dépense payée par Alex pour une ASBL ou une société
 * (Tigerstorm, Prêt…) est marquée « avance » depuis la fiche de la
 * transaction. SYLAS crée la tâche « Se faire rembourser » dans le contexte
 * de l'entité, liée à la transaction, échéance à 30 jours. Retirer la marque,
 * ou changer d'entité, annule la tâche encore ouverte.
 *
 * La catégorie, elle, reste celle d'Actual : SYLAS ne crée aucune écriture
 * de remboursement (le virement reçu sera une transaction comme une autre).
 */
export const ADVANCE_DUE_DAYS = 30;

const contextIdSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const advanceSchema = z.object({ contextId: contextIdSchema.nullable() });

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function markAdvance(
  db: Queryable,
  itemId: string,
  input: z.input<typeof advanceSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<{ taskId: string | null }> {
  const data = advanceSchema.parse(input);
  return withTransaction(db, async (client) => {
    const tx = (
      await client.query<{
        amount_cents: string;
        booked_on: string;
        title: string;
        account_name: string | null;
        advance_context_id: string | null;
        advance_task_id: string | null;
        task_status: string | null;
      }>(
        `SELECT t.amount_cents::text, t.booked_on::text, i.title, a.name AS account_name,
                t.advance_context_id, t.advance_task_id, ts.status AS task_status
           FROM finance_transactions t
           JOIN items i ON i.id = t.item_id
           LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
           LEFT JOIN tasks ts ON ts.item_id = t.advance_task_id
          WHERE t.item_id = $1
          FOR UPDATE OF t`,
        [itemId],
      )
    ).rows[0];
    if (!tx) throw new AppError("NOT_FOUND", "transaction introuvable");
    if (data.contextId === tx.advance_context_id) return { taskId: tx.advance_task_id };

    let label: string | null = null;
    if (data.contextId) {
      if (Number(tx.amount_cents) >= 0) throw new AppError("INVALID_INPUT", "seule une dépense peut être une avance");
      const context = (
        await client.query<{ label: string }>(`SELECT label FROM contexts WHERE id = $1 AND archived_at IS NULL`, [data.contextId])
      ).rows[0];
      if (!context) throw new AppError("INVALID_INPUT", "contexte inconnu");
      label = context.label;
    }

    // L'ancienne tâche, si elle attend encore, n'a plus lieu d'être.
    if (tx.advance_task_id && tx.task_status && !isClosed(tx.task_status)) {
      await setTaskStatus(client, tx.advance_task_id, "cancelled", actor);
    }

    let taskId: string | null = null;
    if (data.contextId && label) {
      const task = await createTaskLinkedTo(
        client,
        {
          title: `Se faire rembourser ${formatCents(-Number(tx.amount_cents))} par ${label}`.slice(0, 500),
          notes: `Avance du ${tx.booked_on} : ${tx.title}${tx.account_name ? ` (compte ${tx.account_name})` : ""}.`.slice(0, 5000),
          contextId: data.contextId,
          dueOn: addDays(tx.booked_on, ADVANCE_DUE_DAYS),
          importance: 2,
        },
        { itemId, relation: "follows_up" },
        actor,
      );
      taskId = task.id;
    }
    await client.query(`UPDATE finance_transactions SET advance_context_id = $2, advance_task_id = $3 WHERE item_id = $1`, [
      itemId,
      data.contextId,
      taskId,
    ]);
    await emitEvent(client, { type: "finance.advance_marked", actor, itemId, payload: { contextId: data.contextId } });
    await audit(client, {
      actor,
      action: "finances.advance_marked",
      target: itemId,
      details: { context: data.contextId },
      ...meta,
    });
    return { taskId };
  });
}
