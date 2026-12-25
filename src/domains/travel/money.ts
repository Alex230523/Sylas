/**
 * Voyages : euros et autres monnaies (pur, lu aussi par le navigateur).
 *
 * Deux montants, deux monnaies :
 * - les DÉPENSES reliées à un voyage viennent du compte en banque : elles sont
 *   en euros, déjà converties par la banque le jour de l'achat ;
 * - le BUDGET peut être prévu dans une autre monnaie. Il ne se compare aux
 *   dépenses qu'avec un taux noté par Alex (une unité = tant d'euros) et le
 *   jour de ce taux. Sans taux, SYLAS ne compare pas et le dit ; il ne va
 *   chercher aucun taux ailleurs.
 */
export type Budget = {
  cents: number | null;
  currency: string;
  /** Euros pour une unité de la monnaie du budget ; null pour un budget en euros ou sans taux. */
  rate: number | null;
  rateOn: string | null;
};

/** Le budget en centimes d'euro ; null s'il n'y a pas de budget, ou pas de taux pour le convertir. */
export function budgetInEuroCents(budget: Pick<Budget, "cents" | "currency" | "rate">): number | null {
  if (budget.cents === null) return null;
  if (budget.currency === "EUR") return budget.cents;
  return budget.rate === null ? null : Math.round(budget.cents * budget.rate);
}

/** Un budget dans une autre monnaie, sans taux : on ne peut pas le comparer aux dépenses. */
export function needsRate(budget: Pick<Budget, "cents" | "currency" | "rate">): boolean {
  return budget.cents !== null && budget.currency !== "EUR" && budget.rate === null;
}

const whole = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("fr-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rateFormat = new Intl.NumberFormat("fr-BE", { maximumSignificantDigits: 6 });

/** « 5 000 MAD », « 463 € » (arrondi à l'unité) ou « 462,50 € » (`cents: true`). */
export function formatMoney(cents: number, currency: string, options: { cents?: boolean } = {}): string {
  const value = (options.cents ? exact : whole).format(options.cents ? cents / 100 : Math.round(cents / 100)).replace("-", "−");
  // Espace insécable, comme Intl : le montant et sa monnaie ne se séparent pas en fin de ligne.
  return `${value}\u00a0${currency === "EUR" ? "€" : currency}`;
}

/** « 1 MAD = 0,0925 € » */
export function formatRate(currency: string, rate: number): string {
  return `1\u00a0${currency} = ${rateFormat.format(rate)}\u00a0€`;
}

/** « 5 000 MAD (≈ 463 €) », « 5 000 MAD, sans taux », « 800 € ». */
export function formatBudget(budget: Pick<Budget, "cents" | "currency" | "rate">): string | null {
  if (budget.cents === null) return null;
  const own = formatMoney(budget.cents, budget.currency);
  if (budget.currency === "EUR") return own;
  const euros = budgetInEuroCents(budget);
  return euros === null ? `${own}, sans taux` : `${own} (≈ ${formatMoney(euros, "EUR")})`;
}

/** Part du budget dépensée, de 0 à 100 ; null sans budget comparable ou pour un budget nul. */
export function budgetShare(spentEuroCents: number, budget: Pick<Budget, "cents" | "currency" | "rate">): number | null {
  const euros = budgetInEuroCents(budget);
  if (euros === null || euros <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((spentEuroCents / euros) * 100)));
}

/**
 * Total de dépenses de plusieurs voyages, sans compter deux fois une dépense
 * reliée à deux voyages. Rend aussi le nombre de dépenses dans ce cas.
 */
export function distinctSpending(parts: readonly (readonly { id: string; cents: number }[])[]): { cents: number; shared: number } {
  const seen = new Map<string, number>();
  let shared = 0;
  for (const list of parts)
    for (const part of list) {
      if (seen.has(part.id)) shared += 1;
      else seen.set(part.id, part.cents);
    }
  return { cents: [...seen.values()].reduce((sum, c) => sum + c, 0), shared };
}
