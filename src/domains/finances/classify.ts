import { withTransaction, type Pool } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { addDays, localDate } from "../../lib/time";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../../ai/gateway";
import {
  categoryJsonSchema,
  categoryResultSchema,
  categorySystemPrompt,
  categoryUserContent,
  type PromptCategory,
  type PromptTransaction,
} from "../../ai/prompts/finance-category";
import { setTransactionCategory } from "./categories";
import { getFinanceSettings, type FinanceSettings } from "./settings";

/**
 * Classement des transactions par Claude (ADR 0027, choix d'Alex : « auto si
 * Claude est sûr »).
 *
 * Passent : les transactions des 90 derniers jours sans catégorie après les
 * règles d'Actual, hors virements, soldes d'ouverture et comptes hors budget,
 * que Claude n'a pas encore vues. Par budget, par paquets de 20 (un appel à
 * Claude Haiku chacun).
 *
 * Claude APPLIQUE seul quand il est sûr — confiance au moins égale au seuil
 * (0,9) ET montant au plus égal au plafond (500 €), Réglages › Finances — ; la
 * catégorie part alors vers Actual comme un choix d'Alex, et reste annulable
 * dans la revue. Sinon il PROPOSE, et Alex accepte ou écarte. Sous 0,5, ou
 * sans réponse utilisable après trois appels, rien n'est proposé : la
 * transaction reste à classer à la main.
 *
 * Une transaction qu'Alex (ou Actual) a classée entre-temps n'est jamais
 * touchée : la réponse est relue sous verrou avant d'être appliquée.
 */
export const CLASSIFY_ACTOR = "automation:classement-transactions" as const;
export const CLASSIFY_BATCH = 20;
export const CLASSIFY_LOOKBACK_DAYS = 90;
/** Sous cette confiance, la réponse ne vaut pas une proposition. */
export const MIN_PROPOSAL_CONFIDENCE = 0.5;
const MAX_ATTEMPTS = 3;
const RETRY_MINUTES = [15, 60, 360];

export type ClassifyRunResult = {
  applied: number;
  proposed: number;
  /** Claude ne sait pas (ou trop peu sûr) : à classer à la main. */
  unsure: number;
  /** Appels ratés (réseau, réponse inutilisable) : réessayés plus tard. */
  failed: number;
  /** Raison de l'arrêt (pas de clé, plafond du mois atteint), sinon null. */
  stoppedBecause: string | null;
  /** Il en reste : le worker repasse tout de suite. */
  more: boolean;
};

type Candidate = {
  item_id: string;
  connector_id: string;
  budget_name: string | null;
  booked_on: string;
  amount_cents: string;
  account_name: string;
  payee: string | null;
  imported_payee: string | null;
  notes: string | null;
  classify_attempts: number;
};

type CategoryRow = { remote_id: string; name: string; group_name: string | null; is_income: boolean };

/** Clé d'un bénéficiaire pour les habitudes : son nom dans Actual, sinon le libellé de la banque. */
function payeeKey(row: { payee: string | null; imported_payee: string | null }): string | null {
  const key = (row.payee ?? row.imported_payee ?? "").trim().toLowerCase();
  return key || null;
}

/** Décision de SYLAS sur une réponse de Claude : appliquer, proposer ou rien. */
export function decide(
  answer: { categoryId: string | null; confidence: number },
  amountCents: number,
  settings: Pick<FinanceSettings, "autoClassify" | "autoMinConfidence" | "autoMaxAmountCents">,
): "applied" | "proposed" | "failed" {
  if (!answer.categoryId || answer.confidence < MIN_PROPOSAL_CONFIDENCE) return "failed";
  const sure =
    settings.autoClassify && answer.confidence >= settings.autoMinConfidence && Math.abs(amountCents) <= settings.autoMaxAmountCents;
  return sure ? "applied" : "proposed";
}

export async function classifyPending(
  pool: Pool,
  deps: AiDeps,
  options: { now?: Date; limit?: number; signal?: AbortSignal } = {},
): Promise<ClassifyRunResult> {
  const now = options.now ?? new Date();
  const result: ClassifyRunResult = { applied: 0, proposed: 0, unsure: 0, failed: 0, stoppedBecause: null, more: false };
  const settings = await getFinanceSettings(pool);
  if (!settings.aiClassify) return result;
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);

  const candidates = (
    await pool.query<Candidate>(
      `SELECT t.item_id, t.connector_id, c.config->>'budgetName' AS budget_name, t.booked_on::text, t.amount_cents::text,
              a.name AS account_name, t.payee, t.imported_payee, t.notes, t.classify_attempts
         FROM finance_transactions t
         JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
         JOIN connectors c ON c.id = t.connector_id AND c.enabled
        WHERE t.category_remote_id IS NULL AND NOT t.transfer AND NOT t.starting_balance AND NOT a.off_budget
          AND t.suggestion_status IS NULL
          AND t.booked_on >= $1::date
          AND t.classify_attempts < $2
          AND (t.classify_next_at IS NULL OR t.classify_next_at <= $3)
          AND NOT EXISTS (SELECT 1 FROM finance_category_outbox o WHERE o.transaction_item_id = t.item_id AND o.status = 'pending')
        ORDER BY t.connector_id, t.booked_on DESC, t.item_id
        LIMIT $4`,
      [addDays(localDate(now), -CLASSIFY_LOOKBACK_DAYS), MAX_ATTEMPTS, now, limit + 1],
    )
  ).rows;
  result.more = candidates.length > limit;
  const byBudget = new Map<string, Candidate[]>();
  for (const row of candidates.slice(0, limit)) {
    const list = byBudget.get(row.connector_id) ?? [];
    list.push(row);
    byBudget.set(row.connector_id, list);
  }

  for (const [connectorId, rows] of byBudget) {
    const categories = (
      await pool.query<CategoryRow>(
        `SELECT remote_id, name, group_name, is_income FROM finance_categories
          WHERE connector_id = $1 AND NOT hidden ORDER BY position, name`,
        [connectorId],
      )
    ).rows;
    // Un budget sans catégorie n'a rien à proposer ; on attend qu'Alex en crée dans Actual.
    if (!categories.length) continue;
    const refOf = new Map(categories.map((c, i) => [c.remote_id, `c${i + 1}`]));
    const idOf = new Map(categories.map((c, i) => [`c${i + 1}`, c.remote_id]));
    const nameOf = new Map(categories.map((c) => [c.remote_id, c.group_name ? `${c.group_name} › ${c.name}` : c.name]));
    const promptCategories: PromptCategory[] = categories.map((c) => ({
      ref: refOf.get(c.remote_id)!,
      name: c.name,
      group: c.group_name,
      income: c.is_income,
    }));
    const system = categorySystemPrompt(rows[0]!.budget_name ?? "Budget", promptCategories);

    for (let start = 0; start < rows.length; start += CLASSIFY_BATCH) {
      const batch = rows.slice(start, start + CLASSIFY_BATCH);
      const habits = await habitsFor(pool, connectorId, batch);
      const refs = batch.map((_, i) => `t${i + 1}`);
      const transactions: PromptTransaction[] = batch.map((row, i) => {
        const habit = habits.get(payeeKey(row) ?? "");
        return {
          ref: refs[i]!,
          bookedOn: row.booked_on,
          amountCents: Number(row.amount_cents),
          account: row.account_name,
          payee: row.payee,
          importedPayee: row.imported_payee,
          notes: row.notes,
          habit:
            habit && nameOf.has(habit.categoryId)
              ? { category: nameOf.get(habit.categoryId)!, count: habit.count, total: habit.total }
              : null,
        };
      });
      const schema = categoryResultSchema(refs, [...idOf.keys()]);
      let answers: Map<string, { categoryId: string | null; confidence: number }>;
      try {
        const { value } = await callClaudeJson(
          pool,
          deps,
          {
            purpose: "transactions",
            system,
            messages: [{ role: "user", content: categoryUserContent(transactions) }],
            jsonSchema: categoryJsonSchema(refs, [...idOf.keys()]),
            maxTokens: 60 + 40 * batch.length,
            actor: CLASSIFY_ACTOR,
            signal: options.signal,
          },
          (raw) => schema.parse(raw),
        );
        answers = new Map(value.map((r) => [r.ref, { categoryId: r.category ? idOf.get(r.category)! : null, confidence: r.confidence }]));
      } catch (error) {
        if (error instanceof AiUnavailableError) {
          // Pas de clé ou plafond du mois atteint : rien n'est marqué, le prochain passage réessaie.
          result.stoppedBecause = error.message;
          result.more = false;
          return result;
        }
        if (!(error instanceof AiCallError)) throw error;
        await retryLater(pool, batch, now);
        result.failed += batch.length;
        continue;
      }

      for (const [i, row] of batch.entries()) {
        const answer = answers.get(refs[i]!);
        if (!answer) {
          // Ligne oubliée dans la réponse : comme un appel raté, pour cette transaction seulement.
          await retryLater(pool, [row], now);
          result.failed++;
          continue;
        }
        const outcome = await applyAnswer(pool, row, answer, settings);
        if (outcome === "applied") result.applied++;
        else if (outcome === "proposed") result.proposed++;
        else if (outcome === "failed") result.unsure++;
      }
    }
  }
  return result;
}

/**
 * Habitudes d'Alex pour les bénéficiaires d'un paquet : la catégorie la plus
 * souvent choisie (dans Actual, ou dans SYLAS par lui) et sur combien de
 * transactions. Les catégories posées seules par Claude ne comptent pas : il
 * ne doit pas apprendre de lui-même.
 */
async function habitsFor(
  pool: Pool,
  connectorId: string,
  batch: readonly Candidate[],
): Promise<Map<string, { categoryId: string; count: number; total: number }>> {
  const keys = [...new Set(batch.map(payeeKey).filter((k): k is string => k !== null))];
  const habits = new Map<string, { categoryId: string; count: number; total: number }>();
  if (!keys.length) return habits;
  const rows = (
    await pool.query<{ key: string; category_remote_id: string; n: number }>(
      `SELECT lower(trim(coalesce(payee, imported_payee))) AS key, category_remote_id, count(*)::int AS n
         FROM finance_transactions
        WHERE connector_id = $1 AND category_remote_id IS NOT NULL
          AND (category_source IS DISTINCT FROM 'claude' OR suggestion_status = 'accepted')
          AND lower(trim(coalesce(payee, imported_payee))) = ANY($2::text[])
        GROUP BY 1, 2`,
      [connectorId, keys],
    )
  ).rows;
  for (const row of rows) {
    const current = habits.get(row.key);
    const total = (current?.total ?? 0) + row.n;
    if (!current || row.n > current.count) habits.set(row.key, { categoryId: row.category_remote_id, count: row.n, total });
    else habits.set(row.key, { ...current, total });
  }
  return habits;
}

async function retryLater(pool: Pool, rows: readonly Candidate[], now: Date): Promise<void> {
  for (const row of rows) {
    const attempts = row.classify_attempts + 1;
    const giveUp = attempts >= MAX_ATTEMPTS;
    await withTransaction(pool, async (client) => {
      const updated = await client.query(
        `UPDATE finance_transactions
            SET classify_attempts = $2,
                classify_next_at = CASE WHEN $3 THEN NULL ELSE $4::timestamptz + make_interval(mins => $5) END,
                suggestion_status = CASE WHEN $3 THEN 'failed' ELSE suggestion_status END,
                suggested_at = CASE WHEN $3 THEN $4::timestamptz ELSE suggested_at END
          WHERE item_id = $1 AND suggestion_status IS NULL AND category_remote_id IS NULL`,
        [row.item_id, attempts, giveUp, now, RETRY_MINUTES[Math.min(attempts, RETRY_MINUTES.length) - 1]],
      );
      if (giveUp && updated.rowCount) {
        await emitEvent(client, {
          type: "finance.suggestion_made",
          actor: CLASSIFY_ACTOR,
          itemId: row.item_id,
          payload: { status: "failed" },
        });
      }
    });
  }
}

/** Applique ou propose, sous verrou : une transaction classée entre-temps n'est pas touchée. */
async function applyAnswer(
  pool: Pool,
  row: Candidate,
  answer: { categoryId: string | null; confidence: number },
  settings: FinanceSettings,
): Promise<"applied" | "proposed" | "failed" | "skipped"> {
  const decision = decide(answer, Number(row.amount_cents), settings);
  return withTransaction(pool, async (client) => {
    const current = (
      await client.query<{ category_remote_id: string | null; suggestion_status: string | null }>(
        `SELECT category_remote_id, suggestion_status FROM finance_transactions WHERE item_id = $1 FOR UPDATE`,
        [row.item_id],
      )
    ).rows[0];
    if (!current || current.category_remote_id || current.suggestion_status) return "skipped";
    // La catégorie peut avoir disparu d'Actual depuis la question.
    const known =
      answer.categoryId &&
      (
        await client.query(`SELECT 1 FROM finance_categories WHERE connector_id = $1 AND remote_id = $2`, [
          row.connector_id,
          answer.categoryId,
        ])
      ).rowCount;
    const finalDecision = known ? decision : "failed";
    if (finalDecision === "applied") {
      await setTransactionCategory(client, row.item_id, answer.categoryId, "claude", CLASSIFY_ACTOR);
      await client.query(`UPDATE finance_transactions SET suggestion_confidence = $2, classify_next_at = NULL WHERE item_id = $1`, [
        row.item_id,
        answer.confidence,
      ]);
    } else {
      await client.query(
        `UPDATE finance_transactions
            SET suggestion_status = $2, suggested_category_remote_id = $3, suggestion_confidence = $4,
                suggested_at = now(), classify_next_at = NULL
          WHERE item_id = $1`,
        [row.item_id, finalDecision, finalDecision === "proposed" ? answer.categoryId : null, answer.confidence],
      );
    }
    await emitEvent(client, {
      type: "finance.suggestion_made",
      actor: CLASSIFY_ACTOR,
      itemId: row.item_id,
      payload: { status: finalDecision },
    });
    return finalDecision;
  });
}
