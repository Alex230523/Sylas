import { z } from "zod";
import type { Queryable } from "../../lib/db";
import { addDays } from "../../lib/time";
import { addMonths, buildBudgetHistory, consentExpiry, monthEnd, type BudgetHistory } from "./format";
import { getTask } from "../tasks/tasks";
import { findSubscriptions, type Subscription } from "./subscriptions";

/**
 * Lectures des finances pour les écrans (/finances, /finances/transactions,
 * /finances/revue, Réglages › Finances) et le cockpit. Rien n'est demandé à
 * Actual ici : tout vient de la copie que la synchro tient à jour.
 *
 * Montants en centimes. Une dépense est négative, une rentrée positive
 * (comme dans Actual).
 */

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

/** Une transaction « à classer » : sans catégorie, ni virement, ni solde d'ouverture, ni compte hors budget. */
const NEEDS_CATEGORY = `t.category_remote_id IS NULL AND NOT t.transfer AND NOT t.starting_balance AND NOT coalesce(a.off_budget, false)`;

export type BudgetSummary = {
  connectorId: string;
  name: string;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  enabled: boolean;
  status: string;
  lastSyncAt: Date | null;
  lastError: string | null;
  publicUrl: string | null;
  serverVersion: string | null;
  bankSyncRequestedAt: Date | null;
  bankSyncError: string | null;
  accounts: number;
  linkedAccounts: number;
  /** Solde des comptes du budget (ouverts, hors comptes « hors budget »). */
  balanceCents: number;
  /** Solde des comptes hors budget (épargne, placements, prêt…). */
  offBudgetCents: number;
  toClassify: number;
  proposals: number;
  pendingWrites: number;
  /** Écritures vers Actual abandonnées (dix essais) : à regarder. */
  failedWrites: number;
  /** Premier consentement bancaire à expirer (AAAA-MM-JJ), d'après les dates notées par Alex. */
  nextConsentExpiry: string | null;
};

export async function listBudgets(db: Queryable): Promise<BudgetSummary[]> {
  const rows = (
    await db.query<{
      id: string;
      config: { budgetName?: string; publicUrl?: string | null };
      context_id: string | null;
      context_label: string | null;
      context_color: string | null;
      enabled: boolean;
      status: string;
      last_sync_at: Date | null;
      last_error: string | null;
      server_version: string | null;
      bank_sync_requested_at: Date | null;
      bank_sync_error: string | null;
      accounts: string;
      linked: string;
      balance: string;
      off_budget: string;
      to_classify: string;
      proposals: string;
      pending: string;
      failed: string;
    }>(
      `SELECT c.id, c.config, c.context_id, ctx.label AS context_label, ctx.color AS context_color, c.enabled, c.status, c.last_sync_at, c.last_error,
              b.server_version, b.bank_sync_requested_at, b.bank_sync_error,
              (SELECT count(*) FROM finance_accounts a WHERE a.connector_id = c.id AND NOT a.closed) AS accounts,
              (SELECT count(*) FROM finance_accounts a WHERE a.connector_id = c.id AND NOT a.closed AND a.bank_sync_source IS NOT NULL) AS linked,
              (SELECT coalesce(sum(balance_cents), 0) FROM finance_accounts a WHERE a.connector_id = c.id AND NOT a.closed AND NOT a.off_budget) AS balance,
              (SELECT coalesce(sum(balance_cents), 0) FROM finance_accounts a WHERE a.connector_id = c.id AND NOT a.closed AND a.off_budget) AS off_budget,
              (SELECT count(*) FROM finance_transactions t
                 LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
                WHERE t.connector_id = c.id AND ${NEEDS_CATEGORY}) AS to_classify,
              (SELECT count(*) FROM finance_transactions t
                WHERE t.connector_id = c.id AND t.category_remote_id IS NULL AND t.suggestion_status = 'proposed') AS proposals,
              (SELECT count(*) FROM finance_category_outbox o WHERE o.connector_id = c.id AND o.status = 'pending') AS pending,
              (SELECT count(*) FROM finance_category_outbox o WHERE o.connector_id = c.id AND o.status = 'failed'
                  AND o.done_at > now() - interval '30 days') AS failed
         FROM connectors c
         LEFT JOIN contexts ctx ON ctx.id = c.context_id
         LEFT JOIN finance_budgets b ON b.connector_id = c.id
        WHERE c.kind = 'actual-budget'
        ORDER BY c.config->>'budgetName', c.id`,
    )
  ).rows;
  const consents = await consentExpiries(db);
  return rows.map((r) => ({
    connectorId: r.id,
    name: r.config.budgetName ?? r.id,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    enabled: r.enabled,
    status: r.status,
    lastSyncAt: r.last_sync_at,
    lastError: r.last_error,
    publicUrl: r.config.publicUrl ?? null,
    serverVersion: r.server_version,
    bankSyncRequestedAt: r.bank_sync_requested_at,
    bankSyncError: r.bank_sync_error,
    accounts: num(r.accounts),
    linkedAccounts: num(r.linked),
    balanceCents: num(r.balance),
    offBudgetCents: num(r.off_budget),
    toClassify: num(r.to_classify),
    proposals: num(r.proposals),
    pendingWrites: num(r.pending),
    failedWrites: num(r.failed),
    nextConsentExpiry:
      consents
        .filter((c) => c.connectorId === r.id && c.expiresOn)
        .map((c) => c.expiresOn!)
        .sort()[0] ?? null,
  }));
}

export type AccountSummary = {
  connectorId: string;
  budgetName: string;
  remoteId: string;
  name: string;
  offBudget: boolean;
  closed: boolean;
  balanceCents: number;
  bankSyncSource: string | null;
  bankSyncStatus: string | null;
  lastBankSyncAt: Date | null;
  consentGivenOn: string | null;
  consentDays: number;
  /** Fin du consentement (AAAA-MM-JJ), si Alex a noté sa date. */
  expiresOn: string | null;
};

export async function listAccounts(db: Queryable, connectorId?: string): Promise<AccountSummary[]> {
  const rows = (
    await db.query<{
      connector_id: string;
      budget_name: string | null;
      remote_id: string;
      name: string;
      off_budget: boolean;
      closed: boolean;
      balance_cents: string;
      bank_sync_source: string | null;
      bank_sync_status: string | null;
      last_bank_sync_at: Date | null;
      consent_given_on: string | null;
      consent_days: number;
    }>(
      `SELECT a.connector_id, c.config->>'budgetName' AS budget_name, a.remote_id, a.name, a.off_budget, a.closed,
              a.balance_cents::text, a.bank_sync_source, a.bank_sync_status, a.last_bank_sync_at,
              a.consent_given_on::text, a.consent_days
         FROM finance_accounts a JOIN connectors c ON c.id = a.connector_id
        WHERE ($1::text IS NULL OR a.connector_id = $1)
        ORDER BY c.config->>'budgetName', a.closed, a.off_budget, a.position, a.name`,
      [connectorId ?? null],
    )
  ).rows;
  return rows.map((r) => ({
    connectorId: r.connector_id,
    budgetName: r.budget_name ?? r.connector_id,
    remoteId: r.remote_id,
    name: r.name,
    offBudget: r.off_budget,
    closed: r.closed,
    balanceCents: num(r.balance_cents),
    bankSyncSource: r.bank_sync_source,
    bankSyncStatus: r.bank_sync_status,
    lastBankSyncAt: r.last_bank_sync_at,
    consentGivenOn: r.consent_given_on,
    consentDays: r.consent_days,
    expiresOn: r.consent_given_on && r.bank_sync_source ? consentExpiry(r.consent_given_on, r.consent_days) : null,
  }));
}

async function consentExpiries(db: Queryable): Promise<{ connectorId: string; expiresOn: string | null }[]> {
  return (await listAccounts(db)).filter((a) => !a.closed).map((a) => ({ connectorId: a.connectorId, expiresOn: a.expiresOn }));
}

export type CategoryOption = { id: string; name: string; group: string; income: boolean };

/** Catégories d'un budget pour les menus (cachées exclues), dans l'ordre d'Actual. */
export async function listCategories(db: Queryable, connectorId: string): Promise<CategoryOption[]> {
  return (
    await db.query<{ remote_id: string; name: string; group_name: string; is_income: boolean }>(
      `SELECT remote_id, name, group_name, is_income FROM finance_categories
        WHERE connector_id = $1 AND NOT hidden ORDER BY is_income DESC, position, name`,
      [connectorId],
    )
  ).rows.map((r) => ({ id: r.remote_id, name: r.name, group: r.group_name, income: r.is_income }));
}

export const TRANSACTION_VIEWS = ["toutes", "a-classer", "claude", "avances"] as const;
export type TransactionView = (typeof TRANSACTION_VIEWS)[number];
export const TRANSACTION_PAGE_SIZE = 50;

export const transactionFilterSchema = z.object({
  budget: z
    .string()
    .regex(/^[a-z0-9-]{1,60}$/)
    .optional()
    .catch(undefined),
  account: z.string().min(1).max(100).optional().catch(undefined),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
  view: z.enum(TRANSACTION_VIEWS).catch("toutes"),
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});
export type TransactionFilter = z.output<typeof transactionFilterSchema>;
/** Ce que l'écran passe (paramètres d'adresse) : tout est facultatif, une valeur invalide retombe sur le défaut. */
export type TransactionFilterInput = Partial<Record<keyof TransactionFilter, unknown>>;

export type TransactionRow = {
  itemId: string;
  connectorId: string;
  budgetName: string;
  bookedOn: string;
  amountCents: number;
  title: string;
  payee: string | null;
  importedPayee: string | null;
  notes: string | null;
  accountId: string;
  accountName: string | null;
  offBudget: boolean;
  categoryId: string | null;
  categoryName: string | null;
  categorySource: "actual" | "claude" | "alex" | null;
  suggestionStatus: "proposed" | "applied" | "accepted" | "rejected" | "failed" | null;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string | null;
  confidence: number | null;
  suggestedAt: Date | null;
  transfer: boolean;
  startingBalance: boolean;
  split: boolean;
  needsCategory: boolean;
  /** Une catégorie choisie dans SYLAS attend d'être écrite dans Actual. */
  pendingWrite: boolean;
  advanceContextId: string | null;
  advanceContextLabel: string | null;
};

/** Colonnes d'une ligne de transaction ; `extra` ajoute des colonnes en tête (fiche). */
const transactionSelect = (extra = "") => `
  SELECT ${extra} t.item_id, t.connector_id, c.config->>'budgetName' AS budget_name, t.booked_on::text, t.amount_cents::text,
         i.title, t.payee, t.imported_payee, t.notes, t.account_remote_id, a.name AS account_name, coalesce(a.off_budget, false) AS off_budget,
         t.category_remote_id, cat.group_name || ' › ' || cat.name AS category_name, t.category_source,
         t.suggestion_status, t.suggested_category_remote_id, sug.group_name || ' › ' || sug.name AS suggested_category_name,
         t.suggestion_confidence::text, t.suggested_at, t.transfer, t.starting_balance, t.parent_remote_id IS NOT NULL AS split,
         (${NEEDS_CATEGORY}) AS needs_category,
         EXISTS (SELECT 1 FROM finance_category_outbox o WHERE o.transaction_item_id = t.item_id AND o.status = 'pending') AS pending_write,
         t.advance_context_id, adv.label AS advance_context_label
    FROM finance_transactions t
    JOIN items i ON i.id = t.item_id
    JOIN connectors c ON c.id = t.connector_id
    LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
    LEFT JOIN finance_categories cat ON cat.connector_id = t.connector_id AND cat.remote_id = t.category_remote_id
    LEFT JOIN finance_categories sug ON sug.connector_id = t.connector_id AND sug.remote_id = t.suggested_category_remote_id
    LEFT JOIN contexts adv ON adv.id = t.advance_context_id`;
const TRANSACTION_SELECT = transactionSelect();

type RawTransaction = {
  item_id: string;
  connector_id: string;
  budget_name: string | null;
  booked_on: string;
  amount_cents: string;
  title: string;
  payee: string | null;
  imported_payee: string | null;
  notes: string | null;
  account_remote_id: string;
  account_name: string | null;
  off_budget: boolean;
  category_remote_id: string | null;
  category_name: string | null;
  category_source: TransactionRow["categorySource"];
  suggestion_status: TransactionRow["suggestionStatus"];
  suggested_category_remote_id: string | null;
  suggested_category_name: string | null;
  suggestion_confidence: string | null;
  suggested_at: Date | null;
  transfer: boolean;
  starting_balance: boolean;
  split: boolean;
  needs_category: boolean;
  pending_write: boolean;
  advance_context_id: string | null;
  advance_context_label: string | null;
};

function toRow(r: RawTransaction): TransactionRow {
  return {
    itemId: r.item_id,
    connectorId: r.connector_id,
    budgetName: r.budget_name ?? r.connector_id,
    bookedOn: r.booked_on,
    amountCents: num(r.amount_cents),
    title: r.title,
    payee: r.payee,
    importedPayee: r.imported_payee,
    notes: r.notes,
    accountId: r.account_remote_id,
    accountName: r.account_name,
    offBudget: r.off_budget,
    categoryId: r.category_remote_id,
    categoryName: r.category_name,
    categorySource: r.category_source,
    suggestionStatus: r.suggestion_status,
    suggestedCategoryId: r.suggested_category_remote_id,
    suggestedCategoryName: r.suggested_category_name,
    confidence: r.suggestion_confidence === null ? null : Number(r.suggestion_confidence),
    suggestedAt: r.suggested_at,
    transfer: r.transfer,
    startingBalance: r.starting_balance,
    split: r.split,
    needsCategory: r.needs_category,
    pendingWrite: r.pending_write,
    advanceContextId: r.advance_context_id,
    advanceContextLabel: r.advance_context_label,
  };
}

export async function listTransactions(
  db: Queryable,
  filter: TransactionFilterInput,
): Promise<{ rows: TransactionRow[]; total: number; page: number; pages: number }> {
  const f = transactionFilterSchema.parse(filter);
  const where: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (f.budget) where.push(`t.connector_id = ${param(f.budget)}`);
  if (f.account) where.push(`t.account_remote_id = ${param(f.account)}`);
  if (f.month) {
    const first = `${f.month}-01`;
    where.push(`t.booked_on BETWEEN ${param(first)}::date AND ${param(monthEnd(first))}::date`);
  }
  if (f.view === "a-classer") where.push(NEEDS_CATEGORY);
  if (f.view === "claude") where.push(`t.category_source = 'claude' AND t.suggestion_status = 'applied'`);
  if (f.view === "avances") where.push(`t.advance_context_id IS NOT NULL`);
  if (f.q) {
    const q = param(f.q.toLowerCase());
    where.push(`(position(${q} in lower(coalesce(t.payee, ''))) > 0 OR position(${q} in lower(coalesce(t.imported_payee, ''))) > 0
                 OR position(${q} in lower(coalesce(t.notes, ''))) > 0)`);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = num(
    (
      await db.query<{ n: string }>(
        `SELECT count(*) AS n FROM finance_transactions t
           LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
         ${clause}`,
        params,
      )
    ).rows[0]?.n,
  );
  const pages = Math.max(1, Math.ceil(total / TRANSACTION_PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const rows = (
    await db.query<RawTransaction>(
      `${TRANSACTION_SELECT} ${clause}
        ORDER BY t.booked_on DESC, t.created_at DESC, t.item_id
        LIMIT ${TRANSACTION_PAGE_SIZE} OFFSET ${(page - 1) * TRANSACTION_PAGE_SIZE}`,
      params,
    )
  ).rows;
  return { rows: rows.map(toRow), total, page, pages };
}

/**
 * Transactions désignées par leurs éléments, par date : les dépenses qu'un
 * autre module a reliées (un voyage, lot 6). Ce module reste le seul à lire ses tables.
 */
export async function transactionsByIds(db: Queryable, itemIds: readonly string[]): Promise<TransactionRow[]> {
  const ids = itemIds.filter((id) => z.uuid().safeParse(id).success);
  if (!ids.length) return [];
  return (
    await db.query<RawTransaction>(`${TRANSACTION_SELECT} WHERE t.item_id = ANY($1::uuid[]) ORDER BY t.booked_on, t.item_id`, [ids])
  ).rows.map(toRow);
}

/**
 * Dépenses des budgets perso entre deux jours (bornes comprises) : sorties
 * réelles, sans virements, soldes d'ouverture ni comptes hors budget. Le
 * module Voyages propose ainsi de relier ce qui a été payé pendant un voyage.
 */
export async function spendingBetween(db: Queryable, from: string, to: string, limit = 50): Promise<TransactionRow[]> {
  const budgets = await personalBudgetIds(db);
  if (!budgets.length) return [];
  return (
    await db.query<RawTransaction>(
      `${TRANSACTION_SELECT}
        WHERE t.connector_id = ANY($1::text[]) AND t.booked_on BETWEEN $2::date AND $3::date
          AND t.amount_cents < 0 AND NOT t.transfer AND NOT t.starting_balance AND NOT coalesce(a.off_budget, false)
          AND i.archived_at IS NULL
        ORDER BY t.booked_on, t.amount_cents, t.item_id
        LIMIT $4`,
      [budgets, from, to, Math.min(Math.max(1, limit), 200)],
    )
  ).rows.map(toRow);
}

export type TransactionDetail = TransactionRow & {
  contextId: string | null;
  publicUrl: string | null;
  /** Dernière écriture vers Actual qui n'a pas abouti (conflit, abandon), s'il y en a une récente. */
  lastWriteProblem: "conflict" | "failed" | null;
  advanceTask: { id: string; title: string; status: string } | null;
};

export async function getTransaction(db: Queryable, itemId: string): Promise<TransactionDetail | null> {
  const raw = (
    await db.query<RawTransaction & { context_id: string | null; config: { publicUrl?: string | null } }>(
      `${transactionSelect("i.context_id, c.config,")} WHERE t.item_id = $1`,
      [itemId],
    )
  ).rows[0];
  if (!raw) return null;
  const problem = (
    await db.query<{ status: "conflict" | "failed" }>(
      `SELECT status FROM finance_category_outbox
        WHERE transaction_item_id = $1 AND status IN ('conflict', 'failed') AND done_at > now() - interval '7 days'
          AND NOT EXISTS (SELECT 1 FROM finance_category_outbox p WHERE p.transaction_item_id = $1 AND p.status IN ('pending', 'sent')
                            AND p.id > finance_category_outbox.id)
        ORDER BY id DESC LIMIT 1`,
      [itemId],
    )
  ).rows[0];
  // La tâche de remboursement, lue par le module Tâches (jamais dans sa table).
  const taskId = (
    await db.query<{ advance_task_id: string | null }>(`SELECT advance_task_id FROM finance_transactions WHERE item_id = $1`, [itemId])
  ).rows[0]?.advance_task_id;
  const task = taskId ? await getTask(db, taskId) : undefined;
  return {
    ...toRow(raw),
    contextId: raw.context_id,
    publicUrl: raw.config.publicUrl ?? null,
    lastWriteProblem: problem?.status ?? null,
    advanceTask: task ? { id: task.id, title: task.title, status: task.status } : null,
  };
}

export type BudgetLine = {
  categoryId: string;
  name: string;
  group: string;
  income: boolean;
  budgetedCents: number;
  /** Dépensé dans le mois : négatif pour une dépense, comme dans Actual. */
  spentCents: number;
  /** Reste disponible (report compris) ; négatif = dépassement. */
  balanceCents: number;
};

/** Budget d'un mois (AAAA-MM-01), tel que lu dans Actual : mois en cours et précédent seulement. */
export async function monthBudget(db: Queryable, connectorId: string, month: string): Promise<BudgetLine[]> {
  return (
    await db.query<{
      category_remote_id: string;
      name: string | null;
      group_name: string | null;
      is_income: boolean | null;
      budgeted_cents: string;
      spent_cents: string;
      balance_cents: string;
    }>(
      `SELECT m.category_remote_id, c.name, c.group_name, c.is_income,
              m.budgeted_cents::text, m.spent_cents::text, m.balance_cents::text
         FROM finance_budget_months m
         JOIN finance_categories c ON c.connector_id = m.connector_id AND c.remote_id = m.category_remote_id AND NOT c.hidden
        WHERE m.connector_id = $1 AND m.month = $2::date
        ORDER BY c.is_income, c.position, c.name`,
      [connectorId, month],
    )
  ).rows.map((r) => ({
    categoryId: r.category_remote_id,
    name: r.name ?? "?",
    group: r.group_name ?? "",
    income: Boolean(r.is_income),
    budgetedCents: num(r.budgeted_cents),
    spentCents: num(r.spent_cents),
    balanceCents: num(r.balance_cents),
  }));
}

/**
 * Historique du budget : les `months` derniers mois (le mois en cours compris)
 * des budgets donnés, catégorie de dépense par catégorie. Ce sont les photos
 * gardées à chaque lecture d'Actual (`pullBudget`) : un mois passé reste tel
 * qu'à sa dernière lecture, une fois le mois suivant terminé.
 */
export async function budgetHistory(db: Queryable, connectorIds: readonly string[], today: string, months = 12): Promise<BudgetHistory> {
  const current = `${today.slice(0, 7)}-01`;
  const list = Array.from({ length: months }, (_, i) => addMonths(current, i - months + 1));
  if (!connectorIds.length) return buildBudgetHistory(list, []);
  const rows = (
    await db.query<{
      connector_id: string;
      category_remote_id: string;
      name: string | null;
      group_name: string | null;
      month: string;
      budgeted_cents: string;
      spent_cents: string;
      balance_cents: string;
    }>(
      `SELECT m.connector_id, m.category_remote_id, c.name, c.group_name, m.month::text,
              m.budgeted_cents::text, m.spent_cents::text, m.balance_cents::text
         FROM finance_budget_months m
         JOIN finance_categories c ON c.connector_id = m.connector_id AND c.remote_id = m.category_remote_id
                                  AND NOT c.hidden AND NOT coalesce(c.is_income, false)
        WHERE m.connector_id = ANY($1::text[]) AND m.month BETWEEN $2::date AND $3::date
        ORDER BY m.connector_id, c.position, c.name, m.month`,
      [connectorIds, list[0], current],
    )
  ).rows;
  return buildBudgetHistory(
    list,
    rows.map((r) => ({
      connectorId: r.connector_id,
      categoryId: r.category_remote_id,
      name: r.name ?? "?",
      group: r.group_name ?? "",
      month: r.month,
      budgetedCents: num(r.budgeted_cents),
      spentCents: num(r.spent_cents),
      balanceCents: num(r.balance_cents),
    })),
  );
}

/** Catégories de dépense en dépassement dans le mois (reste négatif), les plus gros d'abord. */
export function overspent(lines: readonly BudgetLine[]): BudgetLine[] {
  return lines.filter((l) => !l.income && l.balanceCents < 0).sort((a, b) => a.balanceCents - b.balanceCents);
}

/** Budgets de l'entité « perso » (le patrimoine d'Alex) ; à défaut, tous. */
export async function personalBudgetIds(db: Queryable): Promise<string[]> {
  const rows = (
    await db.query<{ id: string; context_id: string | null }>(`SELECT id, context_id FROM connectors WHERE kind = 'actual-budget'`)
  ).rows;
  const personal = rows.filter((r) => r.context_id === "perso").map((r) => r.id);
  return personal.length ? personal : rows.map((r) => r.id);
}

/**
 * Patrimoine net en fin de chaque mois (les `months` derniers, le mois en
 * cours compris) : solde actuel de tous les comptes (hors budget compris),
 * moins ce qui a bougé après la fin du mois. Calculé, pas d'instantané :
 * une correction dans Actual corrige aussi le passé.
 */
export async function netWorthSeries(
  db: Queryable,
  connectorIds: readonly string[],
  today: string,
  months = 12,
): Promise<{ month: string; worthCents: number }[]> {
  if (!connectorIds.length) return [];
  const current = `${today.slice(0, 7)}-01`;
  const ends = Array.from({ length: months }, (_, i) => monthEnd(addMonths(current, i - months + 1)));
  const total = num(
    (
      await db.query<{ total: string }>(
        `SELECT coalesce(sum(balance_cents), 0)::text AS total FROM finance_accounts WHERE connector_id = ANY($1::text[])`,
        [connectorIds],
      )
    ).rows[0]?.total,
  );
  const after = (
    await db.query<{ month_end: string; moved: string }>(
      `SELECT e.month_end::text, coalesce(sum(t.amount_cents), 0)::text AS moved
         FROM unnest($2::date[]) AS e(month_end)
         LEFT JOIN finance_transactions t ON t.connector_id = ANY($1::text[]) AND t.booked_on > e.month_end
        GROUP BY e.month_end`,
      [connectorIds, ends],
    )
  ).rows;
  const moved = new Map(after.map((r) => [r.month_end, num(r.moved)]));
  return ends.map((end) => ({ month: `${end.slice(0, 7)}-01`, worthCents: total - (moved.get(end) ?? 0) }));
}

/** Abonnements détectés dans les 13 derniers mois d'un budget. */
export async function detectSubscriptions(db: Queryable, connectorId: string, today: string): Promise<Subscription[]> {
  const rows = (
    await db.query<{ key: string; label: string; booked_on: string; amount_cents: string; category_name: string | null }>(
      `SELECT lower(trim(coalesce(t.payee, t.imported_payee))) AS key, i.title AS label, t.booked_on::text, t.amount_cents::text,
              cat.group_name || ' › ' || cat.name AS category_name
         FROM finance_transactions t
         JOIN items i ON i.id = t.item_id
         LEFT JOIN finance_categories cat ON cat.connector_id = t.connector_id AND cat.remote_id = t.category_remote_id
        WHERE t.connector_id = $1 AND t.amount_cents < 0 AND NOT t.transfer AND NOT t.starting_balance
          AND coalesce(t.payee, t.imported_payee) IS NOT NULL
          AND t.booked_on > $2::date AND t.booked_on <= $3::date`,
      [connectorId, addDays(today, -400), today],
    )
  ).rows;
  return findSubscriptions(
    rows.map((r) => ({
      key: r.key,
      label: r.label,
      bookedOn: r.booked_on,
      amountCents: num(r.amount_cents),
      categoryName: r.category_name,
    })),
    today,
  );
}

/**
 * Chiffres de la tâche « Revue des finances » : budgets suivis et actifs,
 * transactions à classer, et classées seules par Claude entre `from` et `to`
 * (dates AAAA-MM-JJ, `to` exclu).
 */
export async function reviewCounts(
  db: Queryable,
  from: string,
  to: string,
): Promise<{ budgets: number; toClassify: number; autoApplied: number }> {
  const row = (
    await db.query<{ budgets: string; to_classify: string; auto: string }>(
      `SELECT (SELECT count(*) FROM connectors WHERE kind = 'actual-budget' AND enabled) AS budgets,
              (SELECT count(*) FROM finance_transactions t
                 LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
                WHERE ${NEEDS_CATEGORY}) AS to_classify,
              (SELECT count(*) FROM finance_transactions
                WHERE category_source = 'claude' AND suggestion_status = 'applied'
                  AND suggested_at >= $1::date AND suggested_at < $2::date) AS auto`,
      [from, to],
    )
  ).rows[0];
  return { budgets: num(row?.budgets), toClassify: num(row?.to_classify), autoApplied: num(row?.auto) };
}

export type BudgetReview = {
  budget: BudgetSummary;
  incomeCents: number;
  expenseCents: number;
  /** Classées seules par Claude dans le mois (annulables). */
  autoApplied: TransactionRow[];
  overspent: BudgetLine[];
  subscriptions: Subscription[];
};

/** Revue d'un mois (AAAA-MM-01) : un bloc par budget suivi. */
export async function monthReview(db: Queryable, month: string, today: string): Promise<BudgetReview[]> {
  const end = monthEnd(month);
  const reviews: BudgetReview[] = [];
  for (const budget of await listBudgets(db)) {
    const totals = (
      await db.query<{ income: string; expense: string }>(
        `SELECT coalesce(sum(t.amount_cents) FILTER (WHERE t.amount_cents > 0), 0)::text AS income,
                coalesce(sum(t.amount_cents) FILTER (WHERE t.amount_cents < 0), 0)::text AS expense
           FROM finance_transactions t
           LEFT JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
          WHERE t.connector_id = $1 AND t.booked_on BETWEEN $2::date AND $3::date
            AND NOT t.transfer AND NOT t.starting_balance AND NOT coalesce(a.off_budget, false)`,
        [budget.connectorId, month, end],
      )
    ).rows[0];
    const auto = (
      await db.query<RawTransaction>(
        `${TRANSACTION_SELECT}
          WHERE t.connector_id = $1 AND t.category_source = 'claude' AND t.suggestion_status = 'applied'
            AND t.suggested_at >= $2::date AND t.suggested_at < ($3::date + 1)
          ORDER BY t.booked_on DESC LIMIT 200`,
        [budget.connectorId, month, end],
      )
    ).rows;
    reviews.push({
      budget,
      incomeCents: num(totals?.income),
      expenseCents: num(totals?.expense),
      autoApplied: auto.map(toRow),
      overspent: overspent(await monthBudget(db, budget.connectorId, month)),
      subscriptions: await detectSubscriptions(db, budget.connectorId, today),
    });
  }
  return reviews;
}
