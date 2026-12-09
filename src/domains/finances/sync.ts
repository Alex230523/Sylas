import type { PoolClient, Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveExternalItem, createItem } from "../../lib/items/items";
import { localDate, zonedTimeToInstant } from "../../lib/time";
import { addMonths, consentExpiry, formatSignedCents, monthOf, transactionTitle } from "./format";
import { transactionFingerprint } from "./fingerprint";
import type { ActualAccount, ActualBudgetSession, ActualCategory, ActualTransaction } from "./remote";

/**
 * Lecture d'un budget d'Actual dans SYLAS (ADR 0026) : comptes, catégories,
 * transactions et budget du mois en cours et du précédent.
 *
 * Actual est la source : SYLAS recopie ce qu'il voit, sans jamais écraser ce
 * qui lui est propre (liens, propositions de Claude, avances pour une ASBL).
 * Une catégorie qu'Alex vient de changer dans SYLAS et qui attend son envoi
 * (boîte d'envoi) n'est pas écrasée par la lecture : c'est l'envoi qui
 * tranche, et Actual gagne s'il a changé entre-temps.
 *
 * Une transaction disparue d'Actual (supprimée, fusionnée, ventilée) est
 * archivée dans SYLAS : ses liens et son historique restent.
 */
export const ACTUAL_SOURCE = "actual";

/** Nouvelles transactions rangées au plus par passage : un gros premier import se fait par tranches. */
export const MAX_NEW_PER_RUN = 500;

export type PullOptions = {
  connectorId: string;
  contextId: string | null;
  actor: Actor;
  now?: Date;
  maxNew?: number;
};

export type PullResult = {
  created: number;
  updated: number;
  removed: number;
  /** Il reste des transactions à ranger : la synchro reprend à la minute suivante. */
  continueSoon: boolean;
  /** Fin du plus proche consentement bancaire noté par Alex (centre des connecteurs, santé du système). */
  consentExpiresAt: Date | null;
};

const externalId = (connectorId: string, remoteId: string) => `${connectorId}:${remoteId}`;

type Existing = {
  item_id: string;
  remote_id: string;
  fingerprint: string;
  category_remote_id: string | null;
  suggestion_status: string | null;
  pending: boolean;
};

async function saveAccounts(client: PoolClient, connectorId: string, accounts: ActualAccount[]): Promise<void> {
  for (const [position, account] of accounts.entries()) {
    await client.query(
      `INSERT INTO finance_accounts (connector_id, remote_id, name, off_budget, closed, balance_cents, bank_sync_source,
                                     bank_sync_status, last_bank_sync_at, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (connector_id, remote_id) DO UPDATE
          SET name = EXCLUDED.name, off_budget = EXCLUDED.off_budget, closed = EXCLUDED.closed,
              balance_cents = EXCLUDED.balance_cents, bank_sync_source = EXCLUDED.bank_sync_source,
              bank_sync_status = EXCLUDED.bank_sync_status, last_bank_sync_at = EXCLUDED.last_bank_sync_at,
              position = EXCLUDED.position`,
      [
        connectorId,
        account.id,
        account.name.slice(0, 200) || "Compte",
        account.offBudget,
        account.closed,
        account.balance,
        account.bankSyncSource,
        account.bankSyncStatus,
        account.lastBankSyncAt,
        position,
      ],
    );
  }
  await client.query(`DELETE FROM finance_accounts WHERE connector_id = $1 AND NOT (remote_id = ANY($2::text[]))`, [
    connectorId,
    accounts.map((a) => a.id),
  ]);
}

async function saveCategories(client: PoolClient, connectorId: string, categories: ActualCategory[]): Promise<void> {
  for (const [position, category] of categories.entries()) {
    await client.query(
      `INSERT INTO finance_categories (connector_id, remote_id, name, group_name, is_income, hidden, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (connector_id, remote_id) DO UPDATE
          SET name = EXCLUDED.name, group_name = EXCLUDED.group_name, is_income = EXCLUDED.is_income,
              hidden = EXCLUDED.hidden, position = EXCLUDED.position`,
      [
        connectorId,
        category.id,
        category.name.slice(0, 200) || "Catégorie",
        category.groupName.slice(0, 200) || "Autres",
        category.isIncome,
        category.hidden,
        position,
      ],
    );
  }
  await client.query(`DELETE FROM finance_categories WHERE connector_id = $1 AND NOT (remote_id = ANY($2::text[]))`, [
    connectorId,
    categories.map((c) => c.id),
  ]);
}

function summaryOf(tx: ActualTransaction, accountName: string | undefined): string {
  return [formatSignedCents(tx.amount), accountName].filter(Boolean).join(" · ");
}

/** Lit tout le budget ouvert et met la copie de SYLAS à jour. */
export async function pullBudget(client: PoolClient, budget: ActualBudgetSession, options: PullOptions): Promise<PullResult> {
  const now = options.now ?? new Date();
  const maxNew = options.maxNew ?? MAX_NEW_PER_RUN;
  const { connectorId, actor } = options;

  await client.query(
    `INSERT INTO finance_budgets (connector_id, server_version) VALUES ($1, $2)
     ON CONFLICT (connector_id) DO UPDATE SET server_version = EXCLUDED.server_version`,
    [connectorId, await budget.serverVersion()],
  );

  const accounts = await budget.accounts();
  await saveAccounts(client, connectorId, accounts);
  await saveCategories(client, connectorId, await budget.categories());
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));

  const remote: ActualTransaction[] = [];
  for (const account of accounts) remote.push(...(await budget.transactions(account.id)));

  const existing = new Map(
    (
      await client.query<Existing>(
        `SELECT t.item_id, t.remote_id, t.fingerprint, t.category_remote_id, t.suggestion_status,
                EXISTS (SELECT 1 FROM finance_category_outbox o WHERE o.transaction_item_id = t.item_id AND o.status = 'pending') AS pending
           FROM finance_transactions t WHERE t.connector_id = $1`,
        [connectorId],
      )
    ).rows.map((row) => [row.remote_id, row]),
  );

  let created = 0;
  let updated = 0;
  let skipped = 0;
  // Les plus récentes d'abord : le cockpit est utile dès le premier passage.
  remote.sort((a, b) => b.date.localeCompare(a.date));
  for (const tx of remote) {
    const fingerprint = transactionFingerprint(tx);
    const title = transactionTitle(tx);
    const summary = summaryOf(tx, accountNames.get(tx.accountId));
    const occurredAt = zonedTimeToInstant(tx.date, "12:00");
    const row = existing.get(tx.id);
    if (!row) {
      if (created >= maxNew) {
        skipped++;
        continue;
      }
      const item = await createItem(
        client,
        {
          kind: "transaction",
          title,
          summary,
          contextId: options.contextId,
          source: ACTUAL_SOURCE,
          externalId: externalId(connectorId, tx.id),
          occurredAt,
        },
        actor,
      );
      await client.query(
        `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, parent_remote_id, booked_on,
                                           amount_cents, payee, imported_payee, notes, category_remote_id, transfer,
                                           starting_balance, cleared, reconciled, fingerprint, category_source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
        [
          item.id,
          connectorId,
          tx.id,
          tx.accountId,
          tx.parentId,
          tx.date,
          tx.amount,
          tx.payee?.slice(0, 500) ?? null,
          tx.importedPayee?.slice(0, 500) ?? null,
          tx.notes?.slice(0, 2000) ?? null,
          tx.categoryId,
          tx.transfer,
          tx.startingBalance,
          tx.cleared,
          tx.reconciled,
          fingerprint,
          tx.categoryId ? "actual" : null,
        ],
      );
      created++;
      continue;
    }
    existing.delete(tx.id);
    if (row.fingerprint === fingerprint) continue;
    // Une catégorie choisie dans SYLAS et pas encore envoyée garde la main : l'envoi tranchera.
    const keepLocal = row.pending;
    const categoryChanged = !keepLocal && (tx.categoryId ?? null) !== row.category_remote_id;
    await client.query(
      `UPDATE finance_transactions
          SET account_remote_id = $2, parent_remote_id = $3, booked_on = $4, amount_cents = $5, payee = $6,
              imported_payee = $7, notes = $8, transfer = $9, starting_balance = $10, cleared = $11, reconciled = $12,
              fingerprint = $13,
              category_remote_id = CASE WHEN $14 THEN $15 ELSE category_remote_id END,
              category_source = CASE WHEN $14 THEN (CASE WHEN $15::text IS NULL THEN NULL ELSE 'actual' END) ELSE category_source END,
              -- Catégorisée dans Actual pendant qu'une proposition attendait : la proposition n'a plus d'objet.
              suggestion_status = CASE WHEN $14 AND $15::text IS NOT NULL AND suggestion_status = 'proposed' THEN NULL ELSE suggestion_status END,
              suggested_category_remote_id = CASE WHEN $14 AND $15::text IS NOT NULL AND suggestion_status = 'proposed' THEN NULL ELSE suggested_category_remote_id END,
              suggestion_confidence = CASE WHEN $14 AND $15::text IS NOT NULL AND suggestion_status = 'proposed' THEN NULL ELSE suggestion_confidence END,
              suggested_at = CASE WHEN $14 AND $15::text IS NOT NULL AND suggestion_status = 'proposed' THEN NULL ELSE suggested_at END
        WHERE item_id = $1`,
      [
        row.item_id,
        tx.accountId,
        tx.parentId,
        tx.date,
        tx.amount,
        tx.payee?.slice(0, 500) ?? null,
        tx.importedPayee?.slice(0, 500) ?? null,
        tx.notes?.slice(0, 2000) ?? null,
        tx.transfer,
        tx.startingBalance,
        tx.cleared,
        tx.reconciled,
        fingerprint,
        categoryChanged,
        tx.categoryId,
      ],
    );
    const itemChanged = await client.query(
      `UPDATE items SET title = $2, summary = $3, occurred_at = $4
        WHERE id = $1 AND (title IS DISTINCT FROM $2 OR summary IS DISTINCT FROM $3 OR occurred_at IS DISTINCT FROM $4)`,
      [row.item_id, title, summary, occurredAt],
    );
    const fields = [...(itemChanged.rowCount ? ["title"] : []), ...(categoryChanged ? ["category"] : []), "transaction"];
    await emitEvent(client, { type: "item.updated", actor, itemId: row.item_id, payload: { fields } });
    updated++;
  }

  // Ce qu'Actual ne connaît plus (supprimé, fusionné, ventilé) : archivé dans SYLAS.
  // Sûr même si des nouvelles ont été remises à plus tard : Actual a été lu en entier.
  // L'identifiant externe est libéré : une ventilation annulée fait revenir la
  // transaction d'origine sous son identifiant, et elle redevient un élément neuf.
  let removed = 0;
  for (const row of existing.values()) {
    await client.query(`DELETE FROM finance_transactions WHERE item_id = $1`, [row.item_id]);
    await archiveExternalItem(client, row.item_id, actor);
    removed++;
  }

  // Budget du mois en cours et du précédent (écarts du cockpit et de la revue), relus à chaque fois.
  // Les mois plus anciens restent tels qu'à leur dernière lecture : la photo de fin de mois de l'historique.
  // Un budget suivi depuis peu reçoit d'un coup ses douze derniers mois (ceux qui manquent seulement).
  const current = monthOf(localDate(now));
  const known = new Set(
    (
      await client.query<{ month: string }>(
        `SELECT DISTINCT month::text FROM finance_budget_months WHERE connector_id = $1 AND month >= $2::date`,
        [connectorId, addMonths(current, -(BUDGET_HISTORY_MONTHS - 1))],
      )
    ).rows.map((r) => r.month),
  );
  const missing = Array.from({ length: BUDGET_HISTORY_MONTHS - 2 }, (_, i) => addMonths(current, i - (BUDGET_HISTORY_MONTHS - 1))).filter(
    (m) => !known.has(m),
  );
  for (const month of [...missing, addMonths(current, -1), current]) {
    let lines: Awaited<ReturnType<ActualBudgetSession["budgetMonth"]>>;
    try {
      lines = await budget.budgetMonth(month.slice(0, 7));
    } catch {
      // Mois hors du budget (budget créé après) : rien à lire.
      continue;
    }
    for (const line of lines) {
      await client.query(
        `INSERT INTO finance_budget_months (connector_id, month, category_remote_id, budgeted_cents, spent_cents, balance_cents, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (connector_id, month, category_remote_id) DO UPDATE
            SET budgeted_cents = EXCLUDED.budgeted_cents, spent_cents = EXCLUDED.spent_cents,
                balance_cents = EXCLUDED.balance_cents, updated_at = now()`,
        [connectorId, month, line.categoryId, Math.round(line.budgeted), Math.round(line.spent), Math.round(line.balance)],
      );
    }
    await client.query(
      `DELETE FROM finance_budget_months WHERE connector_id = $1 AND month = $2 AND NOT (category_remote_id = ANY($3::text[]))`,
      [connectorId, month, lines.map((l) => l.categoryId)],
    );
  }

  return { created, updated, removed, continueSoon: skipped > 0, consentExpiresAt: await nearestConsentExpiry(client, connectorId) };
}

/** Mois montrés par l'historique du budget (Finances › Douze derniers mois), le mois en cours compris. */
export const BUDGET_HISTORY_MONTHS = 12;

/** Fin du plus proche consentement bancaire noté pour ce budget (null : aucun noté). */
export async function nearestConsentExpiry(client: Queryable, connectorId: string): Promise<Date | null> {
  const rows = (
    await client.query<{ consent_given_on: string; consent_days: number }>(
      `SELECT consent_given_on::text, consent_days FROM finance_accounts
        WHERE connector_id = $1 AND bank_sync_source IS NOT NULL AND consent_given_on IS NOT NULL AND NOT closed`,
      [connectorId],
    )
  ).rows;
  const ends = rows.map((r) => consentExpiry(r.consent_given_on, r.consent_days)).sort();
  return ends[0] ? zonedTimeToInstant(ends[0], "12:00") : null;
}
