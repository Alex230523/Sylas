import type { Queryable } from "../../lib/db";
import { monthEnd } from "./format";

/**
 * Le mois en un coup d'œil, pour la page Aujourd'hui (maquette du 15 décembre) :
 * ce qui est entré, ce qui est sorti, et où sont partis les sous. On compte
 * les comptes du budget seulement (pas les comptes « hors budget » comme une
 * épargne), sans les virements entre comptes ni les soldes d'ouverture : ils
 * déplacent l'argent sans en faire entrer ni sortir.
 */
export type MonthFlow = {
  /** Le mois, AAAA-MM-01 (comme le reste des Finances). */
  month: string;
  incomeCents: number;
  spentCents: number;
  /** Les plus grosses catégories de dépenses du mois, la plus grosse d'abord ; « À classer » pour le reste sans catégorie. */
  categories: { name: string; spentCents: number }[];
  /** Dépenses des catégories au-delà des cinq premières, regroupées. */
  otherCents: number;
};

const TOP = 5;

/**
 * `connectorIds` : un périmètre seulement (plan unique 26 : la page Finances ne mêle pas perso, club
 * et société) ; `top` : combien de catégories avant « Autres » (toutes pour la répartition détaillée) ;
 * `until` : s'arrêter à une date (le passé du mois en cours, pas ce qui est déjà daté dans le futur).
 */
export async function monthFlow(
  db: Queryable,
  month: string,
  options: { connectorIds?: readonly string[]; top?: number; until?: string } = {},
): Promise<MonthFlow> {
  const from = month;
  const end = monthEnd(month);
  const to = options.until && options.until < end ? options.until : end;
  const top = options.top ?? TOP;
  const scope = `FROM finance_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
     WHERE i.archived_at IS NULL AND t.booked_on BETWEEN $1::date AND $2::date
       AND NOT t.transfer AND NOT t.starting_balance AND NOT a.off_budget
       AND ($3::text[] IS NULL OR t.connector_id = ANY($3::text[]))`;
  const totals = (
    await db.query<{ income: string; spent: string }>(
      `SELECT coalesce(sum(t.amount_cents) FILTER (WHERE t.amount_cents > 0), 0)::text AS income,
              coalesce(sum(-t.amount_cents) FILTER (WHERE t.amount_cents < 0), 0)::text AS spent ${scope}`,
      [from, to, options.connectorIds ?? null],
    )
  ).rows[0]!;
  const rows = (
    await db.query<{ name: string | null; spent: string }>(
      `SELECT c.name, sum(-t.amount_cents)::text AS spent ${scope.replace(
        "JOIN finance_accounts a",
        "LEFT JOIN finance_categories c ON c.connector_id = t.connector_id AND c.remote_id = t.category_remote_id\n      JOIN finance_accounts a",
      )} AND t.amount_cents < 0
        GROUP BY c.name ORDER BY sum(-t.amount_cents) DESC, c.name`,
      [from, to, options.connectorIds ?? null],
    )
  ).rows.map((r) => ({ name: r.name ?? "À classer", spentCents: Number(r.spent) }));
  // Deux budgets peuvent avoir une catégorie du même nom : elles se rejoignent.
  const merged = new Map<string, number>();
  for (const r of rows) merged.set(r.name, (merged.get(r.name) ?? 0) + r.spentCents);
  const sorted = [...merged].map(([name, spentCents]) => ({ name, spentCents })).sort((a, b) => b.spentCents - a.spentCents);
  return {
    month,
    incomeCents: Number(totals.income),
    spentCents: Number(totals.spent),
    categories: sorted.slice(0, top),
    otherCents: sorted.slice(top).reduce((n, c) => n + c.spentCents, 0),
  };
}

/**
 * Entrées et sorties réelles de plusieurs mois d'un périmètre (plan unique 26 : six mois jusqu'au
 * mois en cours). Un mois sans aucune transaction a `empty` : la barre dit « pas de données », pas 0 €.
 */
export async function monthlyFlows(
  db: Queryable,
  connectorIds: readonly string[],
  months: readonly string[],
  until: string,
): Promise<{ month: string; incomeCents: number; spentCents: number; empty: boolean }[]> {
  if (!months.length) return [];
  const rows = (
    await db.query<{ month: string; income: string; spent: string; n: string }>(
      `SELECT to_char(date_trunc('month', t.booked_on), 'YYYY-MM-DD') AS month,
              coalesce(sum(t.amount_cents) FILTER (WHERE t.amount_cents > 0), 0)::text AS income,
              coalesce(sum(-t.amount_cents) FILTER (WHERE t.amount_cents < 0), 0)::text AS spent,
              count(*)::text AS n
         FROM finance_transactions t
         JOIN items i ON i.id = t.item_id
         JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
        WHERE i.archived_at IS NULL AND t.connector_id = ANY($1::text[]) AND NOT t.transfer AND NOT t.starting_balance AND NOT a.off_budget
          AND t.booked_on >= $2::date AND t.booked_on <= $3::date
        GROUP BY 1`,
      [connectorIds, months[0], until],
    )
  ).rows;
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return months.map((month) => {
    const r = byMonth.get(month);
    return { month, incomeCents: Number(r?.income ?? 0), spentCents: Number(r?.spent ?? 0), empty: !r || r.n === "0" };
  });
}
