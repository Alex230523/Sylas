import { withTransaction, type Pool, type Queryable } from "../lib/db";
import { monthStart, nextMonthStart } from "./settings";

/**
 * Budget de l'IA en euros (lot 13, ADR 0044). Le plafond de l'IA est le plus
 * petit de deux nombres : la part réservée à l'IA, et ce qui reste du budget
 * global de SYLAS une fois les coûts fixes payés. Le plafond global est
 * strict : un serveur plus cher réduit d'autant ce que l'IA peut dépenser.
 *
 * Avant chaque appel, son pire coût est RÉSERVÉ sous verrou : deux appels
 * lancés en même temps ne peuvent plus passer tous les deux sous un plafond
 * qu'ils dépassent ensemble.
 */
export type BudgetSettings = {
  monthlyCapEur: number;
  aiCapEur: number;
  /** Euros pour un dollar. */
  usdEurRate: number;
  /** TVA comptée sur la facture de l'IA (0,21 = 21 %). */
  aiVatRate: number;
  updatedAt: Date;
};

/** Verrou consultatif des réservations (arbitraire, propre à SYLAS). */
const RESERVATION_LOCK = 5_141_700_043;

/** Au-delà, une réservation est tenue pour abandonnée (processus tombé en plein appel). */
export const RESERVATION_TTL_MINUTES = 15;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Coût en euros, TTC, d'un montant facturé en dollars. */
export function usdToEur(usd: number, settings: Pick<BudgetSettings, "usdEurRate" | "aiVatRate">): number {
  return round6(usd * settings.usdEurRate * (1 + settings.aiVatRate));
}

/** Plafond de l'IA réellement appliqué : jamais au-delà de ce que laissent les coûts fixes. */
export function effectiveAiCapEur(settings: Pick<BudgetSettings, "monthlyCapEur" | "aiCapEur">, fixedEur: number): number {
  return Math.max(0, Math.round(Math.min(settings.aiCapEur, settings.monthlyCapEur - fixedEur) * 100) / 100);
}

export async function readBudgetSettings(db: Queryable): Promise<BudgetSettings> {
  const row = (
    await db.query<{ monthly_cap_eur: string; ai_cap_eur: string; usd_eur_rate: string; ai_vat_rate: string; updated_at: Date }>(
      `SELECT monthly_cap_eur, ai_cap_eur, usd_eur_rate, ai_vat_rate, updated_at FROM budget_settings WHERE id`,
    )
  ).rows[0];
  if (!row) throw new Error("réglages du budget absents (migration 0033 non appliquée)");
  return {
    monthlyCapEur: Number(row.monthly_cap_eur),
    aiCapEur: Number(row.ai_cap_eur),
    usdEurRate: Number(row.usd_eur_rate),
    aiVatRate: Number(row.ai_vat_rate),
    updatedAt: row.updated_at,
  };
}

/** Total des coûts fixes actifs, par mois. */
export async function fixedCostsEur(db: Queryable): Promise<number> {
  const row = (
    await db.query<{ total: string }>(`SELECT coalesce(sum(monthly_eur), 0)::text AS total FROM budget_fixed_costs WHERE active`)
  ).rows[0]!;
  return Number(row.total);
}

/** Dépense de l'IA du mois civil en cours (heure de Bruxelles), en euros. */
export async function aiSpentEur(db: Queryable, now = new Date()): Promise<number> {
  const row = (
    await db.query<{ spent: string }>(`SELECT coalesce(sum(cost_eur), 0)::text AS spent FROM ai_calls WHERE at >= $1 AND at < $2`, [
      monthStart(now),
      nextMonthStart(now),
    ])
  ).rows[0]!;
  return Number(row.spent);
}

/** Montant retenu par les appels en cours (réservations encore valables). */
export async function aiReservedEur(db: Queryable): Promise<number> {
  const row = (
    await db.query<{ reserved: string }>(
      `SELECT coalesce(sum(amount_eur), 0)::text AS reserved FROM ai_budget_reservations
        WHERE created_at > now() - make_interval(mins => $1)`,
      [RESERVATION_TTL_MINUTES],
    )
  ).rows[0]!;
  return Number(row.reserved);
}

export type Reservation = {
  id: string;
  settings: BudgetSettings;
  capEur: number;
  /** Dépense du mois juste avant cet appel (sans les réservations). */
  spentEur: number;
};

/**
 * Réserve le pire coût d'un appel, ou rend `null` si le plafond serait
 * dépassé. Tout se passe sous un verrou de transaction : les appels
 * simultanés font la queue ici, quelques millisecondes chacun.
 */
export async function reserveAiBudget(
  pool: Pool,
  input: { purpose: string; worstCaseUsd: number; now?: Date },
): Promise<Reservation | null> {
  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock($1)`, [RESERVATION_LOCK]);
    await client.query(`DELETE FROM ai_budget_reservations WHERE created_at <= now() - make_interval(mins => $1)`, [
      RESERVATION_TTL_MINUTES,
    ]);
    const settings = await readBudgetSettings(client);
    const capEur = effectiveAiCapEur(settings, await fixedCostsEur(client));
    const spentEur = await aiSpentEur(client, input.now);
    const reservedEur = await aiReservedEur(client);
    const amountEur = usdToEur(input.worstCaseUsd, settings);
    if (spentEur + reservedEur + amountEur > capEur) return null;
    const id = (
      await client.query<{ id: string }>(`INSERT INTO ai_budget_reservations (purpose, amount_eur) VALUES ($1, $2) RETURNING id`, [
        input.purpose,
        amountEur,
      ])
    ).rows[0]!.id;
    return { id, settings, capEur, spentEur };
  });
}

/** Libère une réservation (sans effet si elle l'est déjà). Appelée dans la transaction qui écrit le coût réel. */
export async function releaseAiReservation(db: Queryable, id: string): Promise<void> {
  await db.query(`DELETE FROM ai_budget_reservations WHERE id = $1`, [id]);
}
