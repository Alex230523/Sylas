/**
 * Plan unique 33 : l'activité d'un projet qui est une application (Prêt d'abord) — calculs sans base de
 * données (la page et les tests l'importent).
 *
 * Les chiffres de l'application viennent du contrat SYLAS (indicateurs à clés stables, voir
 * packages/contrat-sylas/README.md, « Indicateurs d'une application ») ; les revenus de la société
 * viennent de Finances (le budget d'Actual rangé sous la casquette), pas de l'application. Ce que le
 * hub n'expose pas est dit comme tel, jamais inventé.
 */

/** Les indicateurs qu'une application comme Prêt peut envoyer (contrat SYLAS, facultatifs). */
export const APP_METRIC_KEYS = {
  units: "units.active",
  owners: "owners.registered",
  ownersWithVenue: "owners.with_venue",
  bookings: "bookings.month",
  venues: "venues.published",
  commissions: "commissions.month",
} as const;

export type RevenueKind = "subscriptions" | "commissions" | "other";

/**
 * Abonnements et commissions de location se distinguent par la catégorie d'Actual : « Abonnements »,
 * « Commissions (location) »… Le reste des rentrées est compté à part, jamais mêlé à l'un des deux.
 */
export function revenueKind(category: string | null): RevenueKind {
  const name = (category ?? "").toLowerCase();
  if (/abonnement/.test(name)) return "subscriptions";
  if (/commission/.test(name)) return "commissions";
  return "other";
}

export type QuarterBar = { quarter: 1 | 2 | 3 | 4; subscriptions: number; commissions: number; other: number; total: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Les quatre trimestres d'une année ; le total est exactement la somme des segments. */
export function quarterBars(rows: readonly { quarter: number; category: string | null; amountEur: number }[]): QuarterBar[] {
  const bars: QuarterBar[] = ([1, 2, 3, 4] as const).map((quarter) => ({ quarter, subscriptions: 0, commissions: 0, other: 0, total: 0 }));
  for (const r of rows) {
    const bar = bars[r.quarter - 1];
    if (!bar) continue;
    bar[revenueKind(r.category)] = round2(bar[revenueKind(r.category)] + r.amountEur);
  }
  for (const b of bars) b.total = round2(b.subscriptions + b.commissions + b.other);
  return bars;
}

/** Le trimestre d'une date (AAAA-MM-JJ). */
export function quarterOf(day: string): 1 | 2 | 3 | 4 {
  return (Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;
}

/**
 * L'écart des revenus de l'année à ce jour contre la même période de l'année d'avant. Null quand
 * l'année d'avant n'a rien à comparer : pas d'écart inventé.
 */
export function yearToDateChange(current: number, previousSamePeriod: number | null): number | null {
  if (previousSamePeriod === null || previousSamePeriod <= 0) return null;
  return Math.round(((current - previousSamePeriod) / previousSamePeriod) * 100);
}

export type SupportRequest = {
  itemId: string;
  title: string;
  status: "new" | "open" | "waiting" | "closed";
  priority: "low" | "normal" | "high" | "urgent";
  /** Le seul « type » que le hub connaît : arrivée par l'application ou par mail (le contrat n'a pas de bug/question/idée). */
  origin: "app" | "mail";
  receivedAt: Date;
  /** Dernière mise à jour connue de l'application : pour une demande fermée, sa date de clôture. */
  updatedAt: Date | null;
};

export type SupportStats = {
  open: number;
  /** Âge de la plus ancienne demande ouverte, en heures. */
  oldestOpenHours: number | null;
  /** Délai médian de clôture des demandes fermées depuis 90 jours, en heures ; null sans demande fermée. */
  medianCloseHours: number | null;
  /** Les demandes ouvertes, les plus urgentes puis les plus anciennes d'abord. */
  list: SupportRequest[];
};

const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 } as const;
const hours = (ms: number) => Math.max(0, Math.round(ms / 3_600_000));

export function supportStats(requests: readonly SupportRequest[], now: Date): SupportStats {
  const open = requests.filter((r) => r.status !== "closed");
  const since = now.getTime() - 90 * 86_400_000;
  const closed = requests
    .filter((r) => r.status === "closed" && r.updatedAt && r.updatedAt.getTime() >= since)
    .map((r) => hours(r.updatedAt!.getTime() - r.receivedAt.getTime()))
    .sort((a, b) => a - b);
  const median = closed.length
    ? closed.length % 2
      ? closed[(closed.length - 1) / 2]!
      : Math.round((closed[closed.length / 2 - 1]! + closed[closed.length / 2]!) / 2)
    : null;
  return {
    open: open.length,
    oldestOpenHours: open.length ? hours(now.getTime() - Math.min(...open.map((r) => r.receivedAt.getTime()))) : null,
    medianCloseHours: median,
    list: [...open].sort(
      (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.receivedAt.getTime() - b.receivedAt.getTime(),
    ),
  };
}

/** « 9 h », « 3 j » : un délai lisible. */
export function delayLabel(h: number): string {
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} j`;
}

/** Le domaine d'une adresse web (« app-pret.be »), ou null si ce n'est pas une adresse web. */
export function domainOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

export const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
