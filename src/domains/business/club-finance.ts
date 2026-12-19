import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate } from "../../lib/time";
import { listFunding, type Funding } from "./business";
import { fundingFigures, type FundingFigures, type Installment, type Receipt, type Season } from "./club-ledger";

/**
 * Plan unique 32 : les finances d'un club (Tigerstorm) — le compte du club (le budget d'Actual rangé
 * sous la casquette du club), la saison, les tranches attendues des sponsors et subsides, et le
 * rapprochement de leurs versements avec les rentrées du compte.
 *
 * Seul le compte du club compte : un budget personnel d'Alex (casquette Perso) peut porter une avance
 * faite au club ou un remboursement, il n'entre ni dans les revenus du club ni dans un rapprochement.
 * Les événements ne portent ni montant ni nom.
 */

type Meta = { ipAddress?: string | null; userAgent?: string | null };
const localDate = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");

// ── Tranches ───────────────────────────────────────────────────────────────

export const installmentSchema = z.strictObject({
  fundingId: z.uuid(),
  dueOn: localDate,
  amountEur: z.coerce.number().gt(0).max(10_000_000).multipleOf(0.01),
});

export async function addInstallment(db: Queryable, input: z.input<typeof installmentSchema>, actor: Actor, meta: Meta = {}) {
  const d = installmentSchema.parse(input);
  return withTransaction(db, async (client) => {
    const funding = (
      await client.query<{ kind: "sponsor" | "subsidy" }>(`SELECT kind FROM project_funding WHERE id = $1 AND archived_at IS NULL`, [
        d.fundingId,
      ])
    ).rows[0];
    if (!funding) throw new AppError("NOT_FOUND", "financement introuvable");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO project_funding_installments (funding_id, due_on, amount_eur) VALUES ($1, $2, $3) RETURNING id`,
        [d.fundingId, d.dueOn, d.amountEur],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "installment_added", kind: funding.kind } });
    await audit(client, {
      actor,
      action: "business.funding_changed",
      target: d.fundingId,
      details: { action: "installment_added" },
      ...meta,
    });
    return { id };
  });
}

export async function removeInstallment(db: Queryable, id: string, actor: Actor, meta: Meta = {}) {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ funding_id: string; kind: "sponsor" | "subsidy" }>(
        `DELETE FROM project_funding_installments i USING project_funding f
          WHERE i.id = $1 AND f.id = i.funding_id RETURNING i.funding_id, f.kind`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "tranche introuvable");
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "installment_removed", kind: row.kind } });
    await audit(client, {
      actor,
      action: "business.funding_changed",
      target: row.funding_id,
      details: { action: "installment_removed" },
      ...meta,
    });
  });
}

// ── Rapprochement ──────────────────────────────────────────────────────────

/** Les budgets d'Actual rangés sous la casquette du projet : le compte du club. */
async function clubBudgetIds(db: Queryable, contextId: string): Promise<string[]> {
  return (
    await db.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = 'actual-budget' AND context_id = $1 ORDER BY id`, [contextId])
  ).rows.map((r) => r.id);
}

export const receiptSchema = z.strictObject({ fundingId: z.uuid(), transactionItemId: z.uuid() });

/**
 * Reconnaît une rentrée du compte du club comme un versement de ce financement. Refusé : une rentrée
 * déjà rapprochée (de celui-ci ou d'un autre), une dépense, un virement entre comptes, ou une
 * transaction d'un autre budget (le compte personnel d'Alex, par exemple).
 */
export async function linkReceipt(db: Queryable, input: z.input<typeof receiptSchema>, actor: Actor, meta: Meta = {}) {
  const d = receiptSchema.parse(input);
  return withTransaction(db, async (client) => {
    const funding = (
      await client.query<{ kind: "sponsor" | "subsidy"; context_id: string }>(
        `SELECT kind, context_id FROM project_funding WHERE id = $1 AND archived_at IS NULL`,
        [d.fundingId],
      )
    ).rows[0];
    if (!funding) throw new AppError("NOT_FOUND", "financement introuvable");
    const tx = (
      await client.query<{ connector_id: string; amount_cents: string; transfer: boolean }>(
        `SELECT t.connector_id, t.amount_cents::text, t.transfer FROM finance_transactions t JOIN items i ON i.id = t.item_id
          WHERE t.item_id = $1 AND i.archived_at IS NULL`,
        [d.transactionItemId],
      )
    ).rows[0];
    if (!tx) throw new AppError("NOT_FOUND", "transaction introuvable");
    if (!(await clubBudgetIds(client, funding.context_id)).includes(tx.connector_id))
      throw new AppError("CONFLICT", "Cette rentrée n'est pas sur le compte du club : elle ne peut pas être rapprochée.");
    if (Number(tx.amount_cents) <= 0 || tx.transfer)
      throw new AppError("CONFLICT", "Seule une rentrée (pas une dépense ni un virement interne) peut être rapprochée.");
    const inserted = await client.query(
      `INSERT INTO project_funding_receipts (transaction_item_id, funding_id) VALUES ($1, $2) ON CONFLICT (transaction_item_id) DO NOTHING`,
      [d.transactionItemId, d.fundingId],
    );
    if (!inserted.rowCount) throw new AppError("CONFLICT", "Cette rentrée est déjà rapprochée d'un financement.");
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "receipt_linked", kind: funding.kind } });
    await audit(client, { actor, action: "business.funding_changed", target: d.fundingId, details: { action: "receipt_linked" }, ...meta });
    return { linked: true };
  });
}

export async function unlinkReceipt(db: Queryable, transactionItemId: string, actor: Actor, meta: Meta = {}) {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ funding_id: string; kind: "sponsor" | "subsidy" }>(
        `DELETE FROM project_funding_receipts r USING project_funding f
          WHERE r.transaction_item_id = $1 AND f.id = r.funding_id RETURNING r.funding_id, f.kind`,
        [transactionItemId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "rapprochement introuvable");
    await emitEvent(client, { type: "business.funding_changed", actor, payload: { action: "receipt_unlinked", kind: row.kind } });
    await audit(client, {
      actor,
      action: "business.funding_changed",
      target: row.funding_id,
      details: { action: "receipt_unlinked" },
      ...meta,
    });
  });
}

// ── Lecture ────────────────────────────────────────────────────────────────

export type ClubReceipt = Receipt & { payee: string | null };
export type ClubFundingLine = Funding & {
  installments: Installment[];
  receipts: ClubReceipt[];
  figures: FundingFigures;
};
export type ClubFinance = {
  season: Season;
  /** Le compte du club : son budget, sa dernière lecture. Null s'il n'est pas relié. */
  account: { names: string[]; lastSyncAt: Date | null } | null;
  /** Revenus et dépenses de la saison sur le compte du club (sans virements internes ni comptes hors budget). */
  incomeEur: number | null;
  spentEur: number | null;
  /** D'où vient l'argent : les rentrées de la saison par catégorie, la plus grosse d'abord. */
  origins: { name: string; amountEur: number }[];
  funding: ClubFundingLine[];
  /** Rentrées du compte du club pas encore rapprochées (les plus récentes, sur 18 mois) : à proposer au rapprochement. */
  candidates: { itemId: string; bookedOn: string; amountEur: number; payee: string | null }[];
};

const cents = (v: string | number | null) => (v === null ? 0 : Number(v) / 100);

export async function clubFinance(db: Queryable, contextId: string, season: Season, today: string): Promise<ClubFinance> {
  const budgets = await clubBudgetIds(db, contextId);
  const funding = await listFunding(db, contextId);
  const ids = funding.map((f) => f.id);
  const scope = `FROM finance_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
     WHERE i.archived_at IS NULL AND NOT t.transfer AND NOT t.starting_balance AND NOT a.off_budget
       AND t.connector_id = ANY($1::text[])`;
  const [account, totals, origins, installments, receipts, candidates] = await Promise.all([
    budgets.length
      ? db.query<{ name: string; last_sync_at: Date | null }>(
          `SELECT coalesce(config->>'budgetName', label) AS name, last_success_at AS last_sync_at FROM connectors WHERE id = ANY($1::text[])`,
          [budgets],
        )
      : null,
    budgets.length
      ? db.query<{ income: string; spent: string }>(
          `SELECT coalesce(sum(t.amount_cents) FILTER (WHERE t.amount_cents > 0), 0)::text AS income,
                  coalesce(sum(-t.amount_cents) FILTER (WHERE t.amount_cents < 0), 0)::text AS spent
             ${scope} AND t.booked_on BETWEEN $2::date AND $3::date`,
          [budgets, season.start, season.end],
        )
      : null,
    budgets.length
      ? db.query<{ name: string | null; amount: string }>(
          `SELECT c.name, sum(t.amount_cents)::text AS amount
             ${scope.replace(
               "JOIN finance_accounts a",
               "LEFT JOIN finance_categories c ON c.connector_id = t.connector_id AND c.remote_id = t.category_remote_id\n      JOIN finance_accounts a",
             )} AND t.amount_cents > 0 AND t.booked_on BETWEEN $2::date AND $3::date
            GROUP BY c.name ORDER BY sum(t.amount_cents) DESC`,
          [budgets, season.start, season.end],
        )
      : null,
    ids.length
      ? db.query<{ id: string; funding_id: string; due_on: string; amount_eur: string }>(
          `SELECT id, funding_id, due_on::text AS due_on, amount_eur::text FROM project_funding_installments
            WHERE funding_id = ANY($1::uuid[]) ORDER BY due_on`,
          [ids],
        )
      : null,
    ids.length
      ? db.query<{ funding_id: string; item_id: string; booked_on: string; amount_cents: string; payee: string | null }>(
          `SELECT r.funding_id, t.item_id, t.booked_on::text AS booked_on, t.amount_cents::text, coalesce(t.payee, t.imported_payee) AS payee
             FROM project_funding_receipts r JOIN finance_transactions t ON t.item_id = r.transaction_item_id
             JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
            WHERE r.funding_id = ANY($1::uuid[]) ORDER BY t.booked_on`,
          [ids],
        )
      : null,
    budgets.length
      ? db.query<{ item_id: string; booked_on: string; amount_cents: string; payee: string | null }>(
          `SELECT t.item_id, t.booked_on::text AS booked_on, t.amount_cents::text, coalesce(t.payee, t.imported_payee) AS payee
             ${scope} AND t.amount_cents > 0 AND t.booked_on >= ($2::date - interval '18 months')
              AND NOT EXISTS (SELECT 1 FROM project_funding_receipts r WHERE r.transaction_item_id = t.item_id)
            ORDER BY t.booked_on DESC LIMIT 60`,
          [budgets, today],
        )
      : null,
  ]);
  const byFunding = <T extends { funding_id: string }>(rows: readonly T[] | undefined, id: string) =>
    (rows ?? []).filter((r) => r.funding_id === id);
  const lines: ClubFundingLine[] = funding.map((f) => {
    const inst = byFunding(installments?.rows, f.id).map((r) => ({ id: r.id, dueOn: r.due_on, amountEur: Number(r.amount_eur) }));
    const recs = byFunding(receipts?.rows, f.id).map((r) => ({
      transactionItemId: r.item_id,
      bookedOn: r.booked_on,
      amountEur: cents(r.amount_cents),
      payee: r.payee,
    }));
    return { ...f, installments: inst, receipts: recs, figures: fundingFigures(f, inst, recs, season) };
  });
  const lastSync = account?.rows.map((r) => r.last_sync_at).filter((d): d is Date => d !== null) ?? [];
  return {
    season,
    account: account
      ? {
          names: account.rows.map((r) => r.name),
          lastSyncAt: lastSync.length ? new Date(Math.min(...lastSync.map((d) => d.getTime()))) : null,
        }
      : null,
    incomeEur: totals ? cents(totals.rows[0]!.income) : null,
    spentEur: totals ? cents(totals.rows[0]!.spent) : null,
    origins: (origins?.rows ?? []).map((r) => ({ name: r.name ?? "À classer", amountEur: cents(r.amount) })),
    funding: lines,
    candidates: (candidates?.rows ?? []).map((r) => ({
      itemId: r.item_id,
      bookedOn: r.booked_on,
      amountEur: cents(r.amount_cents),
      payee: r.payee,
    })),
  };
}
