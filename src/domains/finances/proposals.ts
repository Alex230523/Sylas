import { z } from "zod";
import { isPool, withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { acceptSuggestion } from "./categories";
import { CLASSIFY_ACTOR } from "./classify";
import { getFinanceSettings } from "./settings";

/**
 * Le lot de catégories que Claude propose sans les appliquer (plan unique 22,
 * fenêtre « À valider ») : ce qu'il y a dans le lot, ce qui est sûr et ce qui
 * est à regarder, ce que le classement a coûté, et les écritures vers Actual
 * restées en échec. Valider « tout » ne vaut que pour le lot montré à Alex :
 * une proposition arrivée entre-temps attend la fois suivante.
 */

export type Proposal = {
  itemId: string;
  label: string;
  amountCents: number;
  bookedOn: string;
  category: string;
  confidence: number;
  budget: string;
  suggestedAt: Date;
};

export type FailedWrite = { itemId: string; label: string; error: string | null };

export type ProposalBatch = {
  proposals: Proposal[];
  /** Le seuil « sûr » des réglages (0,9 : plus de 90 %). */
  threshold: number;
  failedWrites: FailedWrite[];
  /** Coût des appels de classement qui ont fait ce lot, en euros ; null si aucun appel n'est retrouvé. */
  aiCostEur: number | null;
};

/** Les écritures abandonnées après dix essais, encore justes (la catégorie n'a pas changé depuis), sur 30 jours. */
const FAILED_WRITES = `
  SELECT DISTINCT ON (o.transaction_item_id) o.id, o.transaction_item_id, o.last_error,
         coalesce(t.payee, t.imported_payee, 'Transaction') AS label
    FROM finance_category_outbox o
    JOIN finance_transactions t ON t.item_id = o.transaction_item_id
   WHERE o.status = 'failed' AND o.done_at > now() - interval '30 days'
     AND t.category_remote_id IS NOT DISTINCT FROM o.category_remote_id
     AND NOT EXISTS (SELECT 1 FROM finance_category_outbox n WHERE n.transaction_item_id = o.transaction_item_id AND n.id > o.id)
   ORDER BY o.transaction_item_id, o.id DESC`;

export async function proposalBatch(db: Queryable): Promise<ProposalBatch> {
  const [settings, rows, failed] = await Promise.all([
    getFinanceSettings(db),
    db.query<{
      item_id: string;
      label: string;
      amount_cents: string;
      booked_on: string;
      category: string | null;
      confidence: string | null;
      budget: string | null;
      suggested_at: Date;
    }>(
      `SELECT t.item_id, coalesce(t.payee, t.imported_payee, 'Transaction') AS label, t.amount_cents::text, t.booked_on::text,
              c.name AS category, t.suggestion_confidence::text AS confidence, co.config->>'budgetName' AS budget, t.suggested_at
         FROM finance_transactions t
         JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
         JOIN connectors co ON co.id = t.connector_id
         LEFT JOIN finance_categories c ON c.connector_id = t.connector_id AND c.remote_id = t.suggested_category_remote_id
        WHERE t.suggestion_status = 'proposed' AND t.category_remote_id IS NULL AND t.suggested_category_remote_id IS NOT NULL
        ORDER BY t.booked_on DESC, t.item_id
        LIMIT 200`,
    ),
    db.query<{ id: string; transaction_item_id: string; last_error: string | null; label: string }>(FAILED_WRITES),
  ]);
  const proposals = rows.rows.map((r) => ({
    itemId: r.item_id,
    label: r.label,
    amountCents: Number(r.amount_cents),
    bookedOn: r.booked_on,
    category: r.category ?? "?",
    confidence: Number(r.confidence ?? 0),
    budget: r.budget ?? "Budget",
    suggestedAt: r.suggested_at,
  }));
  let aiCostEur: number | null = null;
  if (proposals.length) {
    const times = proposals.map((p) => p.suggestedAt.getTime());
    // Un passage du classement appelle Claude, puis note ses réponses : l'appel précède la proposition de quelques secondes.
    const cost = (
      await db.query<{ n: string; total: string }>(
        `SELECT count(*)::text AS n, coalesce(sum(cost_eur), 0)::text AS total FROM ai_calls
          WHERE purpose = 'transactions' AND actor = $1 AND at BETWEEN $2 AND $3`,
        [CLASSIFY_ACTOR, new Date(Math.min(...times) - 15 * 60_000), new Date(Math.max(...times) + 60_000)],
      )
    ).rows[0]!;
    aiCostEur = Number(cost.n) > 0 ? Number(cost.total) : null;
  }
  return {
    proposals,
    threshold: settings.autoMinConfidence,
    failedWrites: failed.rows.map((r) => ({ itemId: r.transaction_item_id, label: r.label, error: r.last_error })),
    aiCostEur,
  };
}

export const acceptAllSchema = z.object({ itemIds: z.array(z.uuid()).min(1).max(200) });

export type AcceptAllResult = { accepted: number; failed: { itemId: string; reason: string }[]; notice: string };

/**
 * « Tout valider » : accepte la catégorie proposée pour chacune des transactions MONTRÉES. Chacune
 * passe seule : une qui a changé entre-temps (déjà classée, proposition écartée) ne fait pas tomber
 * les autres, et reste à voir une par une.
 */
export async function acceptProposals(db: Queryable, itemIds: readonly string[], actor: Actor): Promise<AcceptAllResult> {
  const ids = acceptAllSchema.parse({ itemIds: [...new Set(itemIds)] }).itemIds;
  const failed: AcceptAllResult["failed"] = [];
  let accepted = 0;
  // Dans la transaction de l'appelant, chaque validation a son point de reprise : un échec n'emporte qu'elle.
  const nested = !isPool(db);
  for (const itemId of ids) {
    if (nested) await db.query("SAVEPOINT accept_proposal");
    try {
      await acceptSuggestion(db, itemId, actor);
      if (nested) await db.query("RELEASE SAVEPOINT accept_proposal");
      accepted++;
    } catch (error) {
      if (nested) await db.query("ROLLBACK TO SAVEPOINT accept_proposal");
      if (!(error instanceof AppError)) throw error;
      failed.push({ itemId, reason: error.message });
    }
  }
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const validated = `${accepted} catégorie${accepted > 1 ? "s" : ""} validée${accepted > 1 ? "s" : ""}`;
  return {
    accepted,
    failed,
    notice: failed.length
      ? `${validated} ; ${plural(failed.length, "échec")} (déjà classée ou proposition changée) : à voir une par une.`
      : `${validated}. ${accepted > 1 ? "Elles partent" : "Elle part"} vers Actual à la prochaine synchronisation.`,
  };
}

/**
 * « Réessayer les échecs » : remet en attente les seules écritures vers Actual abandonnées (et encore
 * justes), pas tout le lot. Chacune repart avec dix nouveaux essais.
 */
export async function retryFailedWrites(db: Queryable, actor: Actor): Promise<{ retried: number; notice: string }> {
  return withTransaction(db, async (client) => {
    const failed = (await client.query<{ id: string; transaction_item_id: string }>(FAILED_WRITES)).rows;
    let retried = 0;
    for (const row of failed) {
      // Une écriture déjà relancée ailleurs (en attente) n'est pas doublée.
      const pending = await client.query(`SELECT 1 FROM finance_category_outbox WHERE transaction_item_id = $1 AND status = 'pending'`, [
        row.transaction_item_id,
      ]);
      if (pending.rowCount) continue;
      await client.query(
        `UPDATE finance_category_outbox SET status = 'pending', attempts = 0, last_error = NULL, done_at = NULL, next_attempt_at = now()
          WHERE id = $1`,
        [row.id],
      );
      await emitEvent(client, { type: "finance.category_queued", actor, itemId: row.transaction_item_id, payload: { reason: "retry" } });
      retried++;
    }
    return {
      retried,
      notice: retried
        ? `${retried} écriture${retried > 1 ? "s" : ""} relancée${retried > 1 ? "s" : ""} vers Actual.`
        : "Aucune écriture en échec.",
    };
  });
}
