import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { notify } from "../../lib/notifications/notifications";
import type { Logger } from "../../lib/logger";
import { localDate } from "../../lib/time";
import { ActualAuthError, type ActualBankSyncResult, type ActualRemote } from "./remote";

/**
 * Catégories des transactions : ce que SYLAS écrit dans Actual (ADR 0026).
 *
 * Un choix fait dans SYLAS (Alex, ou Claude quand il est sûr, ADR 0027) est
 * appliqué TOUT DE SUITE dans la copie de SYLAS et mis en boîte d'envoi. Le
 * worker l'écrit ensuite dans Actual, après avoir relu la catégorie
 * actuelle : si Alex l'a changée dans Actual entre-temps, Actual gagne
 * (conflit), et la lecture suivante remet la copie de SYLAS d'accord.
 *
 * Le même passage demande à Actual sa synchro bancaire quand c'est l'heure
 * (Réglages › Finances, toutes les 8 heures par défaut).
 */
export type CategoryReason = "alex" | "claude" | "undo";

export const MAX_PUSH_ATTEMPTS = 10;

type TxRow = {
  item_id: string;
  connector_id: string;
  remote_id: string;
  category_remote_id: string | null;
  transfer: boolean;
  starting_balance: boolean;
  off_budget: boolean | null;
  suggestion_status: string | null;
  suggested_category_remote_id: string | null;
};

async function lockTransaction(client: Queryable, itemId: string): Promise<TxRow> {
  const row = (
    await client.query<TxRow>(
      `SELECT t.item_id, t.connector_id, t.remote_id, t.category_remote_id, t.transfer, t.starting_balance,
              a.off_budget, t.suggestion_status, t.suggested_category_remote_id
         FROM finance_transactions t
         LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
        WHERE t.item_id = $1
        FOR UPDATE OF t`,
      [itemId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "transaction introuvable");
  return row;
}

/**
 * Choisit la catégorie d'une transaction (null : la retirer). Elle part
 * ensuite vers Actual par la boîte d'envoi.
 */
export async function setTransactionCategory(
  db: Queryable,
  itemId: string,
  categoryId: string | null,
  reason: CategoryReason,
  actor: Actor,
): Promise<void> {
  await withTransaction(db, async (client) => {
    const tx = await lockTransaction(client, itemId);
    if (tx.transfer || tx.starting_balance) {
      throw new AppError("CONFLICT", "un virement entre tes comptes ou un solde d'ouverture se règle dans Actual");
    }
    if (tx.off_budget) throw new AppError("CONFLICT", "un compte hors budget n'a pas de catégories dans Actual");
    if (categoryId) {
      const known = await client.query(`SELECT 1 FROM finance_categories WHERE connector_id = $1 AND remote_id = $2`, [
        tx.connector_id,
        categoryId,
      ]);
      if (!known.rowCount) throw new AppError("INVALID_INPUT", "catégorie inconnue dans ce budget");
    }

    const pending = (
      await client.query<{ id: string; expected_category: string | null }>(
        `SELECT id::text, expected_category FROM finance_category_outbox WHERE transaction_item_id = $1 AND status = 'pending' FOR UPDATE`,
        [itemId],
      )
    ).rows[0];
    if (pending) {
      if ((pending.expected_category ?? null) === categoryId) {
        // Retour à la catégorie de départ : plus rien à écrire.
        await client.query(`DELETE FROM finance_category_outbox WHERE id = $1`, [pending.id]);
      } else {
        await client.query(
          `UPDATE finance_category_outbox SET category_remote_id = $2, reason = $3, next_attempt_at = now() WHERE id = $1`,
          [pending.id, categoryId, reason],
        );
      }
    } else if ((tx.category_remote_id ?? null) !== categoryId) {
      await client.query(
        `INSERT INTO finance_category_outbox (transaction_item_id, connector_id, remote_id, expected_category, category_remote_id, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [itemId, tx.connector_id, tx.remote_id, tx.category_remote_id, categoryId, reason],
      );
    } else {
      return;
    }

    // Ce que devient la proposition de Claude.
    let suggestion = tx.suggestion_status;
    if (reason === "claude") suggestion = "applied";
    else if (reason === "undo") suggestion = "rejected";
    else if (tx.suggestion_status === "proposed" || tx.suggestion_status === "applied") {
      suggestion = categoryId && categoryId === tx.suggested_category_remote_id ? "accepted" : "rejected";
    }
    await client.query(
      `UPDATE finance_transactions
          SET category_remote_id = $2,
              category_source = $3,
              suggestion_status = $4,
              suggested_at = CASE WHEN $4::text IS NULL THEN NULL ELSE coalesce(suggested_at, now()) END,
              suggested_category_remote_id = CASE WHEN $5 THEN $2 ELSE suggested_category_remote_id END
        WHERE item_id = $1`,
      [itemId, categoryId, categoryId ? (reason === "claude" ? "claude" : "alex") : null, suggestion, reason === "claude"],
    );
    await emitEvent(client, { type: "finance.category_queued", actor, itemId, payload: { reason } });
  });
}

/** Accepte la catégorie proposée par Claude. */
export async function acceptSuggestion(db: Queryable, itemId: string, actor: Actor): Promise<void> {
  const row = (
    await db.query<{ suggested_category_remote_id: string | null; suggestion_status: string | null }>(
      `SELECT suggested_category_remote_id, suggestion_status FROM finance_transactions WHERE item_id = $1`,
      [itemId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "transaction introuvable");
  if (row.suggestion_status !== "proposed" || !row.suggested_category_remote_id) {
    throw new AppError("CONFLICT", "aucune proposition en attente pour cette transaction");
  }
  await setTransactionCategory(db, itemId, row.suggested_category_remote_id, "alex", actor);
}

/** Écarte la proposition de Claude : la transaction reste à classer à la main. */
export async function rejectSuggestion(db: Queryable, itemId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE finance_transactions SET suggestion_status = 'rejected' WHERE item_id = $1 AND suggestion_status = 'proposed'`,
      [itemId],
    );
    if (!result.rowCount) throw new AppError("CONFLICT", "aucune proposition en attente pour cette transaction");
    await emitEvent(client, { type: "item.updated", actor, itemId, payload: { fields: ["suggestion"] } });
  });
}

/** Annule un classement fait seul par Claude : la transaction redevient « à classer ». */
export async function undoAutoCategory(db: Queryable, itemId: string, actor: Actor): Promise<void> {
  const row = (
    await db.query<{ suggestion_status: string | null; category_source: string | null }>(
      `SELECT suggestion_status, category_source FROM finance_transactions WHERE item_id = $1`,
      [itemId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "transaction introuvable");
  if (row.suggestion_status !== "applied" || row.category_source !== "claude") {
    throw new AppError("CONFLICT", "cette catégorie n'a pas été posée par Claude");
  }
  await setTransactionCategory(db, itemId, null, "undo", actor);
}

type OutboxRow = {
  id: string;
  transaction_item_id: string;
  remote_id: string;
  expected_category: string | null;
  category_remote_id: string | null;
  reason: CategoryReason;
  attempts: number;
};

function backoff(attempts: number, now: Date): Date {
  return new Date(now.getTime() + Math.min(2 ** attempts, 360) * 60_000);
}

export type PushInput = {
  connectorId: string;
  syncId: string;
  budgetName: string;
  actor: Actor;
  now?: Date;
  logger?: Logger;
};

/** La synchro bancaire de ce budget est-elle à demander maintenant ? */
async function bankSyncDue(db: Queryable, connectorId: string, now: Date): Promise<boolean> {
  const row = (
    await db.query<{ hours: number; requested: Date | null; linked: boolean }>(
      `SELECT s.bank_sync_hours AS hours, b.bank_sync_requested_at AS requested,
              EXISTS (SELECT 1 FROM finance_accounts a WHERE a.connector_id = $1 AND a.bank_sync_source IS NOT NULL AND NOT a.closed) AS linked
         FROM finance_settings s LEFT JOIN finance_budgets b ON b.connector_id = $1`,
      [connectorId],
    )
  ).rows[0];
  if (!row || row.hours <= 0 || !row.linked) return false;
  return !row.requested || now.getTime() - row.requested.getTime() >= row.hours * 3_600_000;
}

/**
 * Écrit dans Actual les catégories en attente, puis demande la synchro
 * bancaire si c'est l'heure. Ne touche pas Actual quand il n'y a rien à faire.
 */
export async function pushBudget(pool: Pool, remote: ActualRemote, input: PushInput): Promise<{ pushed: number; conflicts: number }> {
  const now = input.now ?? new Date();
  const rows = (
    await pool.query<OutboxRow>(
      `SELECT id::text, transaction_item_id, remote_id, expected_category, category_remote_id, reason, attempts
         FROM finance_category_outbox
        WHERE connector_id = $1 AND status = 'pending' AND next_attempt_at <= $2
        ORDER BY id LIMIT 200`,
      [input.connectorId, now],
    )
  ).rows;
  const syncBank = await bankSyncDue(pool, input.connectorId, now);
  if (!rows.length && !syncBank) return { pushed: 0, conflicts: 0 };

  const outcomes = new Map<string, "sent" | "conflict">();
  let bank: ActualBankSyncResult | null = null;
  try {
    await remote.withBudget(input.syncId, async (budget) => {
      let written = 0;
      for (const row of rows) {
        const current = await budget.currentCategory(row.remote_id);
        if (current === undefined) {
          outcomes.set(row.id, "conflict");
        } else if ((current ?? null) === (row.category_remote_id ?? null)) {
          // Déjà écrite (envoi précédent interrompu juste après l'écriture).
          outcomes.set(row.id, "sent");
        } else if ((current ?? null) !== (row.expected_category ?? null)) {
          outcomes.set(row.id, "conflict");
        } else {
          await budget.setCategory(row.remote_id, row.category_remote_id);
          outcomes.set(row.id, "sent");
          written++;
        }
      }
      if (written) await budget.sync();
      if (syncBank) {
        bank = await budget.bankSync();
        await budget.sync();
      }
    });
  } catch (error) {
    if (error instanceof ActualAuthError) throw error;
    // Actual injoignable ou en erreur : chaque écriture attend son prochain essai.
    for (const row of rows) {
      const attempts = row.attempts + 1;
      await withTransaction(pool, async (client) => {
        if (attempts >= MAX_PUSH_ATTEMPTS) {
          await client.query(
            `UPDATE finance_category_outbox SET status = 'failed', attempts = $2, last_error = $3, done_at = now() WHERE id = $1`,
            [row.id, attempts, String((error as Error).message).slice(0, 500)],
          );
          await emitEvent(client, {
            type: "finance.category_failed",
            actor: input.actor,
            itemId: row.transaction_item_id,
            payload: { attempts },
          });
          await notify(client, {
            level: "warning",
            title: "Une catégorie n'a pas pu être écrite dans Actual",
            body: "Elle reste visible dans SYLAS ; choisis-la à nouveau quand Actual répondra.",
            href: `/finances/transactions/${row.transaction_item_id}`,
            itemId: row.transaction_item_id,
            source: "finances",
          });
        } else {
          await client.query(`UPDATE finance_category_outbox SET attempts = $2, last_error = $3, next_attempt_at = $4 WHERE id = $1`, [
            row.id,
            attempts,
            String((error as Error).message).slice(0, 500),
            backoff(attempts, now),
          ]);
        }
      });
    }
    if (syncBank) {
      await pool.query(
        `INSERT INTO finance_budgets (connector_id, bank_sync_requested_at, bank_sync_error) VALUES ($1, $2, $3)
         ON CONFLICT (connector_id) DO UPDATE SET bank_sync_requested_at = EXCLUDED.bank_sync_requested_at, bank_sync_error = EXCLUDED.bank_sync_error`,
        [input.connectorId, now, String((error as Error).message).slice(0, 300)],
      );
    }
    throw error;
  }

  let pushed = 0;
  let conflicts = 0;
  for (const row of rows) {
    const outcome = outcomes.get(row.id) ?? "conflict";
    await withTransaction(pool, async (client) => {
      await client.query(`UPDATE finance_category_outbox SET status = $2, done_at = now(), attempts = attempts + 1 WHERE id = $1`, [
        row.id,
        outcome,
      ]);
      await emitEvent(client, {
        type: outcome === "sent" ? "finance.category_pushed" : "finance.category_conflicted",
        actor: input.actor,
        itemId: row.transaction_item_id,
        payload: { reason: row.reason },
      });
    });
    if (outcome === "sent") pushed++;
    else conflicts++;
  }

  // Affectée dans le rappel ci-dessus : TypeScript ne le voit pas.
  const result = bank as ActualBankSyncResult | null;
  if (syncBank && result) {
    const failure = result.errors[0] ?? null;
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO finance_budgets (connector_id, bank_sync_requested_at, bank_sync_error) VALUES ($1, $2, $3)
         ON CONFLICT (connector_id) DO UPDATE SET bank_sync_requested_at = EXCLUDED.bank_sync_requested_at, bank_sync_error = EXCLUDED.bank_sync_error`,
        [input.connectorId, now, failure ? failure.message || failure.code : null],
      );
      await emitEvent(client, {
        type: "finance.bank_sync_requested",
        actor: input.actor,
        itemId: null,
        payload: { newTransactions: result.newTransactions, failed: Boolean(failure) },
      });
      if (failure) {
        await notify(client, {
          level: "warning",
          title: `Synchro bancaire en échec : ${input.budgetName}`.slice(0, 200),
          body: `${failure.message || failure.code}. Ouvre le compte dans Actual pour voir ce que demande la banque.`.slice(0, 2000),
          href: "/finances",
          source: "finances",
          dedupeKey: `bank-sync-${input.connectorId}-${localDate(now)}`,
        });
      }
    });
    input.logger?.info("synchro bancaire demandée à Actual", {
      connector: input.connectorId,
      newTransactions: result.newTransactions,
      failed: Boolean(failure),
    });
  }
  return { pushed, conflicts };
}
