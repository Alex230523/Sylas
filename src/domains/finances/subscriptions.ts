/**
 * Abonnements détectés (revue mensuelle, lot 4) : un même bénéficiaire payé à
 * intervalle régulier, pour un montant stable. Fonction pure : la requête est
 * dans overview.ts, les tests dans tests/unit/finances.test.ts.
 *
 * - mensuel : au moins 3 paiements, écart médian de 26 à 35 jours ;
 * - annuel : au moins 2 paiements, écart médian de 350 à 380 jours ;
 * - montant stable : chaque paiement à 15 % près du montant médian ;
 * - toujours en cours : le dernier paiement date de moins d'une fois et demie
 *   l'écart (un abonnement résilié disparaît de lui-même).
 */
export type PaymentRow = { key: string; label: string; bookedOn: string; amountCents: number; categoryName: string | null };

export type Subscription = {
  label: string;
  cadence: "mensuel" | "annuel";
  /** Montant habituel (médiane, en centimes, positif). */
  amountCents: number;
  lastOn: string;
  nextOn: string;
  /** Coût sur un an. */
  yearlyCents: number;
  categoryName: string | null;
  payments: number;
};

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** Même jour, `months` mois plus tard (le 31 devient le dernier jour d'un mois plus court). */
function shiftMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

export function findSubscriptions(rows: readonly PaymentRow[], today: string): Subscription[] {
  const groups = new Map<string, PaymentRow[]>();
  for (const row of rows) {
    if (row.amountCents >= 0) continue;
    const list = groups.get(row.key) ?? [];
    list.push(row);
    groups.set(row.key, list);
  }
  const found: Subscription[] = [];
  for (const payments of groups.values()) {
    // Deux paiements le même jour (une ventilation) comptent pour un.
    const byDay = new Map<string, PaymentRow>();
    for (const p of payments) {
      const known = byDay.get(p.bookedOn);
      byDay.set(p.bookedOn, known ? { ...known, amountCents: known.amountCents + p.amountCents } : p);
    }
    const sorted = [...byDay.values()].sort((a, b) => a.bookedOn.localeCompare(b.bookedOn));
    if (sorted.length < 2) continue;
    const gaps = sorted.slice(1).map((p, i) => daysBetween(sorted[i]!.bookedOn, p.bookedOn));
    const gap = median(gaps);
    const cadence = gap >= 26 && gap <= 35 && sorted.length >= 3 ? "mensuel" : gap >= 350 && gap <= 380 ? "annuel" : null;
    if (!cadence) continue;
    const amounts = sorted.map((p) => -p.amountCents);
    const usual = median(amounts);
    if (usual <= 0 || amounts.some((a) => Math.abs(a - usual) > usual * 0.15)) continue;
    const last = sorted[sorted.length - 1]!;
    if (daysBetween(last.bookedOn, today) > gap * 1.5) continue;
    found.push({
      label: last.label,
      cadence,
      amountCents: usual,
      lastOn: last.bookedOn,
      nextOn: shiftMonths(last.bookedOn, cadence === "mensuel" ? 1 : 12),
      yearlyCents: cadence === "mensuel" ? usual * 12 : usual,
      categoryName: last.categoryName,
      payments: sorted.length,
    });
  }
  return found.sort((a, b) => b.yearlyCents - a.yearlyCents || a.label.localeCompare(b.label, "fr"));
}
