import { leaseState, type LeaseLine } from "./property-format";

/**
 * Montants réels d'un bien (ADR 0071) : calculs purs sur ses mouvements — les
 * transactions d'Actual rattachées et les mouvements saisis à la main.
 */
export type MovementSource = "link" | "rule" | "issue" | "manual";
export const MOVEMENT_SOURCE_LABELS: Record<MovementSource, string> = {
  link: "transaction reliée",
  rule: "transaction, par une règle",
  issue: "transaction d'un problème",
  manual: "saisi à la main",
};

export const RULE_DIRECTIONS = { any: "Entrées et sorties", in: "Entrées seulement", out: "Sorties seulement" } as const;
export type RuleDirection = keyof typeof RULE_DIRECTIONS;
export const RULE_DIRECTION_IDS = Object.keys(RULE_DIRECTIONS) as [RuleDirection, ...RuleDirection[]];

export type MovementLine = { date: string; amountCents: number };

export type LedgerTotals = { receivedCents: number; paidCents: number; netCents: number; count: number };

/** Reçu, payé et net d'une période (bornes comprises). */
export function ledgerTotals(movements: MovementLine[], from: string, to: string): LedgerTotals {
  const totals: LedgerTotals = { receivedCents: 0, paidCents: 0, netCents: 0, count: 0 };
  for (const m of movements) {
    if (m.date < from || m.date > to) continue;
    totals.count += 1;
    if (m.amountCents > 0) totals.receivedCents += m.amountCents;
    else totals.paidCents += -m.amountCents;
  }
  totals.netCents = totals.receivedCents - totals.paidCents;
  return totals;
}

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Le mois (AAAA-MM) décalé de `offset` mois. */
export function shiftMonth(month: string, offset: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + offset;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export type RentLease = LeaseLine & { paymentDay: number | null };
export type MissingRent = { month: string; dueOn: string; expectedCents: number; receivedCents: number };

/**
 * Loyers attendus qui ne se voient pas dans les mouvements du bien.
 *
 * Pour le mois en cours et les deux précédents : chaque bail qui courait le
 * jour du paiement (le jour noté, sinon le 1er) doit un loyer ; passé un délai
 * de grâce, on compare la somme due aux entrées du mois. Les entrées comptent
 * pour tout le bien, pas bail par bail : un virement ne dit pas quel bail il
 * paie. Ce n'est pas un constat d'impayé : le loyer peut être arrivé sur un
 * compte que SYLAS ne lit pas. L'appelant ne pose la question que si le bien
 * est suivi (au moins une entrée déjà vue, ou une règle).
 */
export function missingRents(leases: RentLease[], movements: MovementLine[], today: string, graceDays = 5, months = 3): MissingRent[] {
  const current = today.slice(0, 7);
  const missing: MissingRent[] = [];
  for (let offset = -(months - 1); offset <= 0; offset += 1) {
    const month = shiftMonth(current, offset);
    const [year, m] = month.split("-").map(Number) as [number, number];
    let expected = 0;
    let latestDue = "";
    for (const lease of leases) {
      const dueOn = `${month}-${pad(Math.min(lease.paymentDay ?? 1, lastDay(year, m)))}`;
      // Le bail doit courir le jour du paiement, et le délai de grâce être passé.
      if (leaseState(lease, dueOn) !== "running" || addDays(dueOn, graceDays) > today) continue;
      expected += lease.rentCents;
      if (dueOn > latestDue) latestDue = dueOn;
    }
    if (expected === 0) continue;
    const received = movements.filter((x) => x.amountCents > 0 && x.date.slice(0, 7) === month).reduce((sum, x) => sum + x.amountCents, 0);
    if (received < expected) missing.push({ month, dueOn: latestDue, expectedCents: expected, receivedCents: received });
  }
  return missing;
}

const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
/** « décembre 2026 ». */
export const monthName = (month: string) => MONTH.format(new Date(`${month}-01T00:00:00Z`));

/** « d'octobre 2026 », « de mars 2027 » : l'élision devant une voyelle. */
export const ofMonth = (month: string) => {
  const name = monthName(month);
  return /^[aeiouéèêô]/i.test(name) ? `d'${name}` : `de ${name}`;
};
