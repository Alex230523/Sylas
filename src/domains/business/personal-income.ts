import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { patchOf } from "../../lib/patch";
import { listPayouts, payoutSchema, type PayoutRow } from "./business";
import type { PayoutKind } from "./format";
import { TAX_PARAMS, validationKey, type TaxValidation } from "./tax-notes";

/**
 * Plan unique 34 : ce que Prêt verse à Alex — droits d'auteur, dividendes — à part des revenus de la
 * société. Un versement se corrige, se rapproche d'une rentrée du compte PERSONNEL d'Alex (budget
 * d'Actual de la casquette Perso, jamais celui de la société), et les repères fiscaux n'entrent dans
 * un calcul qu'une fois validés par Alex. Les événements ne portent ni montant ni nom.
 */

type Meta = { ipAddress?: string | null; userAgent?: string | null };

// ── Correction ─────────────────────────────────────────────────────────────

export const payoutPatchSchema = patchOf(payoutSchema.omit({ contextId: true }));

export async function updatePayout(db: Queryable, id: string, raw: unknown, actor: Actor, meta: Meta = {}): Promise<void> {
  const d = payoutPatchSchema.parse(raw);
  const fields = Object.entries({
    kind: d.kind,
    paid_on: d.paidOn,
    gross_eur: d.grossEur,
    withholding_rate: d.withholdingRate,
    note: d.note,
  }).filter(([, v]) => v !== undefined);
  if (!fields.length) throw new AppError("INVALID_INPUT", "Rien à corriger.");
  await withTransaction(db, async (client) => {
    const sets = fields.map(([col], i) => `${col} = $${i + 2}`).join(", ");
    const row = (
      await client.query<{ kind: PayoutKind }>(`UPDATE income_payouts SET ${sets} WHERE id = $1 RETURNING kind`, [
        id,
        ...fields.map(([, v]) => v ?? null),
      ])
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "versement introuvable");
    await emitEvent(client, { type: "business.payout_changed", actor, payload: { action: "updated", kind: row.kind } });
    await audit(client, {
      actor,
      action: "business.payout_changed",
      target: id,
      details: { action: "updated", fields: fields.map(([col]) => col) },
      ...meta,
    });
  });
}

// ── Rapprochement ──────────────────────────────────────────────────────────

/** Les budgets d'Actual de la casquette Perso : le seul compte où un versement à Alex peut arriver. */
async function personalBudgetIds(db: Queryable): Promise<string[]> {
  return (
    await db.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = 'actual-budget' AND context_id = 'perso' ORDER BY id`)
  ).rows.map((r) => r.id);
}

export const payoutReceiptSchema = z.strictObject({ payoutId: z.uuid(), transactionItemId: z.uuid() });

/**
 * Reconnaît une rentrée du compte personnel comme le versement reçu. Refusé : une rentrée déjà
 * rapprochée, un versement déjà rapproché, une dépense, un virement interne, ou une transaction d'un
 * autre budget — celui de la société en premier lieu : ses rentrées sont les revenus de Prêt, pas ceux
 * d'Alex.
 */
export async function linkPayoutReceipt(db: Queryable, input: z.input<typeof payoutReceiptSchema>, actor: Actor, meta: Meta = {}) {
  const d = payoutReceiptSchema.parse(input);
  return withTransaction(db, async (client) => {
    const payout = (await client.query<{ kind: PayoutKind }>(`SELECT kind FROM income_payouts WHERE id = $1`, [d.payoutId])).rows[0];
    if (!payout) throw new AppError("NOT_FOUND", "versement introuvable");
    const tx = (
      await client.query<{ connector_id: string; amount_cents: string; transfer: boolean }>(
        `SELECT t.connector_id, t.amount_cents::text, t.transfer FROM finance_transactions t JOIN items i ON i.id = t.item_id
          WHERE t.item_id = $1 AND i.archived_at IS NULL`,
        [d.transactionItemId],
      )
    ).rows[0];
    if (!tx) throw new AppError("NOT_FOUND", "transaction introuvable");
    if (!(await personalBudgetIds(client)).includes(tx.connector_id))
      throw new AppError("CONFLICT", "Cette rentrée n'est pas sur ton compte personnel : elle ne peut pas être rapprochée d'un versement.");
    if (Number(tx.amount_cents) <= 0 || tx.transfer)
      throw new AppError("CONFLICT", "Seule une rentrée (pas une dépense ni un virement interne) peut être rapprochée.");
    const inserted = await client.query(
      `INSERT INTO income_payout_receipts (transaction_item_id, payout_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [d.transactionItemId, d.payoutId],
    );
    if (!inserted.rowCount) throw new AppError("CONFLICT", "Ce versement ou cette rentrée est déjà rapproché.");
    await emitEvent(client, { type: "business.payout_changed", actor, payload: { action: "receipt_linked", kind: payout.kind } });
    await audit(client, { actor, action: "business.payout_changed", target: d.payoutId, details: { action: "receipt_linked" }, ...meta });
    return { linked: true };
  });
}

export async function unlinkPayoutReceipt(db: Queryable, payoutId: string, actor: Actor, meta: Meta = {}) {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: PayoutKind }>(
        `DELETE FROM income_payout_receipts r USING income_payouts p WHERE r.payout_id = $1 AND p.id = r.payout_id RETURNING p.kind`,
        [payoutId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "rapprochement introuvable");
    await emitEvent(client, { type: "business.payout_changed", actor, payload: { action: "receipt_unlinked", kind: row.kind } });
    await audit(client, { actor, action: "business.payout_changed", target: payoutId, details: { action: "receipt_unlinked" }, ...meta });
  });
}

// ── Validation des repères ─────────────────────────────────────────────────

/** Valider un repère : la clé de validation et l'année désignent une valeur relevée dans `TAX_PARAMS`. */
export const taxValidationSchema = z.strictObject({
  key: z.string().max(60),
  incomeYear: z.number().int().min(2000).max(2100),
  validated: z.boolean(),
});

export async function setTaxValidation(
  db: Queryable,
  input: z.input<typeof taxValidationSchema>,
  today: string,
  actor: Actor,
  meta: Meta = {},
) {
  const d = taxValidationSchema.parse(input);
  // On ne valide que ce qui est relevé, et pour la valeur relevée : jamais un chiffre apporté par la requête.
  const param = TAX_PARAMS.find((p) => validationKey(p) === d.key && p.incomeYear === d.incomeYear);
  if (!param) throw new AppError("NOT_FOUND", "repère inconnu");
  await withTransaction(db, async (client) => {
    if (d.validated)
      await client.query(
        `INSERT INTO tax_parameter_validations (key, income_year, value, validated_on) VALUES ($1, $2, $3, $4)
         ON CONFLICT (key, income_year) DO UPDATE SET value = EXCLUDED.value, validated_on = EXCLUDED.validated_on`,
        [d.key, d.incomeYear, param.value, today],
      );
    else await client.query(`DELETE FROM tax_parameter_validations WHERE key = $1 AND income_year = $2`, [d.key, d.incomeYear]);
    await emitEvent(client, { type: "business.tax_param_changed", actor, payload: { action: d.validated ? "validated" : "unvalidated" } });
    await audit(client, {
      actor,
      action: "business.tax_param_changed",
      target: `${d.key}:${d.incomeYear}`,
      details: { action: d.validated ? "validated" : "unvalidated" },
      ...meta,
    });
  });
}

export async function listTaxValidations(db: Queryable): Promise<TaxValidation[]> {
  const rows = await db.query<{ key: string; income_year: number; value: string; validated_on: string }>(
    `SELECT key, income_year, value::text, validated_on::text AS validated_on FROM tax_parameter_validations`,
  );
  return rows.rows.map((r) => ({ key: r.key, incomeYear: r.income_year, value: Number(r.value), validatedOn: r.validated_on }));
}

// ── Lecture ────────────────────────────────────────────────────────────────

export type PayoutReceipt = { transactionItemId: string; bookedOn: string; amountEur: number; payee: string | null; account: string };

export type PersonalIncome = {
  payouts: (PayoutRow & { receipt: PayoutReceipt | null; corrected: boolean })[];
  /** Budgets personnels branchés : sans eux, pas de rapprochement possible. */
  personalBudgets: string[];
  /** Rentrées du compte personnel pas encore rapprochées (18 mois) : à proposer au rapprochement. */
  candidates: PayoutReceipt[];
  validations: TaxValidation[];
};

const cents = (v: string) => Number(v) / 100;

export async function personalIncome(db: Queryable, contextId: string, today: string): Promise<PersonalIncome> {
  const [payouts, budgets, validations] = await Promise.all([listPayouts(db, contextId), personalBudgetIds(db), listTaxValidations(db)]);
  const ids = payouts.map((p) => p.id);
  const tx = `FROM finance_transactions t
      JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
      JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id`;
  type Row = { payout_id?: string; item_id: string; booked_on: string; amount_cents: string; payee: string | null; account: string };
  const [receipts, updated, candidates] = await Promise.all([
    ids.length
      ? db.query<Row>(
          `SELECT r.payout_id, t.item_id, t.booked_on::text AS booked_on, t.amount_cents::text, coalesce(t.payee, t.imported_payee) AS payee, a.name AS account
             FROM income_payout_receipts r JOIN finance_transactions t ON t.item_id = r.transaction_item_id
             JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
             JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
            WHERE r.payout_id = ANY($1::uuid[])`,
          [ids],
        )
      : null,
    ids.length
      ? db.query<{ id: string; corrected: boolean }>(
          `SELECT id, updated_at > created_at AS corrected FROM income_payouts WHERE id = ANY($1::uuid[])`,
          [ids],
        )
      : null,
    budgets.length
      ? db.query<Row>(
          `SELECT t.item_id, t.booked_on::text AS booked_on, t.amount_cents::text, coalesce(t.payee, t.imported_payee) AS payee, a.name AS account
             ${tx}
            WHERE t.connector_id = ANY($1::text[]) AND t.amount_cents > 0 AND NOT t.transfer AND NOT t.starting_balance
              AND t.booked_on >= ($2::date - interval '18 months')
              AND NOT EXISTS (SELECT 1 FROM income_payout_receipts r WHERE r.transaction_item_id = t.item_id)
            ORDER BY t.booked_on DESC LIMIT 60`,
          [budgets, today],
        )
      : null,
  ]);
  const asReceipt = (r: Row): PayoutReceipt => ({
    transactionItemId: r.item_id,
    bookedOn: r.booked_on,
    amountEur: cents(r.amount_cents),
    payee: r.payee,
    account: r.account,
  });
  return {
    payouts: payouts.map((p) => {
      const r = receipts?.rows.find((x) => x.payout_id === p.id);
      return { ...p, receipt: r ? asReceipt(r) : null, corrected: updated?.rows.find((x) => x.id === p.id)?.corrected ?? false };
    }),
    personalBudgets: budgets,
    candidates: (candidates?.rows ?? []).map(asReceipt),
    validations,
  };
}
