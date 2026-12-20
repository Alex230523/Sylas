import { addDays, daysBetween } from "../../lib/time";

/**
 * Calculs purs des fenêtres de projet (lot 14B) : où en sont les
 * défraiements d'une année, ce qu'un versement laisse après précompte, et
 * l'évolution d'un indicateur du méga hub. Sans base : la page, les tests et
 * un composant client peuvent les appeler.
 */

export const ALLOWANCE_KINDS = ["volunteer_coach", "volunteer", "social_worker"] as const;
export type AllowanceKind = (typeof ALLOWANCE_KINDS)[number];

export const ALLOWANCE_LABELS: Record<AllowanceKind, string> = {
  volunteer_coach: "Défraiement de coach (volontaire)",
  volunteer: "Défraiement de volontaire",
  social_worker: "Travailleur social",
};

/** Les deux seuils d'alerte par défaut : 80 % puis 95 % du plafond de l'année (réglables par plafond, plan unique 31). */
export const ALLOWANCE_THRESHOLDS = [0.8, 0.95] as const;

export type AllowanceCap = {
  year: number;
  kind: AllowanceKind;
  yearlyCapEur: number;
  dailyCapEur: number | null;
  source: string;
  /** Seuils d'alerte de ce plafond (part du plafond) ; absents, ceux par défaut. */
  warnRatio?: number;
  criticalRatio?: number;
};

/** Les seuils d'un plafond : les siens, sinon 80 % et 95 %. */
export function capThresholds(cap: Pick<AllowanceCap, "warnRatio" | "criticalRatio">): readonly [number, number] {
  return [cap.warnRatio ?? ALLOWANCE_THRESHOLDS[0], cap.criticalRatio ?? ALLOWANCE_THRESHOLDS[1]];
}

/**
 * Une projection n'est montrée que si elle est fiable : au moins cinq journées notées et un mois écoulé
 * dans l'année. Avant, une seule journée en janvier « atteindrait le plafond en mars » ; la fenêtre dit
 * plutôt qu'il est trop tôt.
 */
export const PROJECTION_MIN_DAYS = 5;
export const PROJECTION_MIN_ELAPSED = 30;

export type AllowanceProgress = {
  kind: AllowanceKind;
  doneEur: number;
  days: number;
  capEur: number;
  leftEur: number;
  ratio: number;
  /** Journées encore possibles au plafond journalier ; null sans plafond par jour. */
  daysLeft: number | null;
  averageEur: number | null;
  /** Date où le plafond serait atteint au rythme observé depuis le 1er janvier, si c'est cette année et si la projection est fiable. */
  reachedOn: string | null;
  /** « fiable » : la projection est calculée ; « tôt » : pas encore assez de journées ou de temps écoulé. */
  projection: "reliable" | "early";
  /** Les seuils d'alerte de ce plafond. */
  thresholds: readonly [number, number];
  level: "ok" | "warning" | "critical";
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Où en est un régime de défraiement pour l'année de `today`. */
export function allowanceProgress(
  cap: AllowanceCap,
  entries: readonly { day: string; amountEur: number }[],
  today: string,
): AllowanceProgress {
  const year = cap.year;
  const mine = entries.filter((e) => e.day.startsWith(`${year}-`));
  const doneEur = round2(mine.reduce((n, e) => n + e.amountEur, 0));
  const leftEur = round2(Math.max(0, cap.yearlyCapEur - doneEur));
  const ratio = cap.yearlyCapEur > 0 ? doneEur / cap.yearlyCapEur : 0;
  const elapsed = daysBetween(`${year}-01-01`, today) + 1;
  const reliable = mine.length >= PROJECTION_MIN_DAYS && elapsed >= PROJECTION_MIN_ELAPSED;
  const thresholds = capThresholds(cap);
  let reachedOn: string | null = null;
  if (reliable && doneEur > 0 && leftEur > 0 && today.startsWith(`${year}-`)) {
    const perDay = doneEur / elapsed;
    const date = addDays(today, Math.ceil(leftEur / perDay));
    if (date.startsWith(`${year}-`)) reachedOn = date;
  }
  return {
    kind: cap.kind,
    doneEur,
    days: mine.length,
    capEur: cap.yearlyCapEur,
    leftEur,
    ratio,
    daysLeft: cap.dailyCapEur ? Math.floor(leftEur / cap.dailyCapEur) : null,
    averageEur: mine.length ? round2(doneEur / mine.length) : null,
    reachedOn,
    projection: reliable ? "reliable" : "early",
    thresholds,
    level: ratio >= thresholds[1] ? "critical" : ratio >= thresholds[0] ? "warning" : "ok",
  };
}

/** Le seuil franchi par un ajout (le plus haut), ou null : pour n'alerter qu'au passage. */
export function crossedThreshold(
  capEur: number,
  beforeEur: number,
  afterEur: number,
  thresholds: readonly number[] = ALLOWANCE_THRESHOLDS,
): number | null {
  const crossed = thresholds.filter((t) => beforeEur < t * capEur && afterEur >= t * capEur);
  return crossed.length ? crossed[crossed.length - 1]! : null;
}

export const PAYOUT_KINDS = ["royalties", "dividend", "other"] as const;
export type PayoutKind = (typeof PAYOUT_KINDS)[number];

export const PAYOUT_LABELS: Record<PayoutKind, string> = {
  royalties: "Droits d'auteur",
  dividend: "Dividende",
  other: "Autre versement",
};

export type Payout = { kind: PayoutKind; paidOn: string; grossEur: number; withholdingRate: number | null };

type KindTotals = { grossEur: number; withheldEur: number; netEur: number | null; count: number; unknown: number };

export type YearPayouts = {
  year: number;
  grossEur: number;
  /** Précompte retenu des versements dont le taux est connu. */
  withheldEur: number;
  /** Null dès qu'un versement de l'année n'a pas de précompte connu : un net partiel serait faux. */
  netEur: number | null;
  /** Versements de l'année sans précompte connu. */
  unknown: number;
  count: number;
  byKind: Record<PayoutKind, KindTotals>;
};

/** Les versements d'une année, par nature : brut, précompte retenu (celui du relevé), net. */
export function payoutsOfYear(payouts: readonly Payout[], year: number): YearPayouts {
  const byKind = Object.fromEntries(
    PAYOUT_KINDS.map((k) => [k, { grossEur: 0, withheldEur: 0, netEur: 0, count: 0, unknown: 0 }]),
  ) as Record<PayoutKind, KindTotals>;
  for (const p of payouts) {
    if (!p.paidOn.startsWith(`${year}-`)) continue;
    const k = byKind[p.kind];
    k.count += 1;
    k.grossEur += p.grossEur;
    if (p.withholdingRate === null) k.unknown += 1;
    else k.withheldEur += round2(p.grossEur * p.withholdingRate);
  }
  for (const k of PAYOUT_KINDS) {
    const t = byKind[k];
    t.grossEur = round2(t.grossEur);
    t.withheldEur = round2(t.withheldEur);
    t.netEur = t.unknown ? null : round2(t.grossEur - t.withheldEur);
  }
  const sum = (f: (t: KindTotals) => number) => round2(PAYOUT_KINDS.reduce((n, k) => n + f(byKind[k]), 0));
  const grossEur = sum((t) => t.grossEur);
  const withheldEur = sum((t) => t.withheldEur);
  const unknown = sum((t) => t.unknown);
  return {
    year,
    grossEur,
    withheldEur,
    netEur: unknown ? null : round2(grossEur - withheldEur),
    unknown,
    count: sum((t) => t.count),
    byKind,
  };
}

/** Les années où un versement a été noté, de la plus récente à la plus ancienne. */
export function payoutYears(payouts: readonly Pick<Payout, "paidOn">[]): number[] {
  return [...new Set(payouts.map((p) => Number(p.paidOn.slice(0, 4))))].sort((a, b) => b - a);
}

/** Écart entre le net attendu d'un versement et la rentrée rapprochée ; null si le net n'est pas connu. */
export function receiptGap(p: Pick<Payout, "grossEur" | "withholdingRate">, receivedEur: number): number | null {
  if (p.withholdingRate === null) return null;
  return round2(receivedEur - round2(p.grossEur - round2(p.grossEur * p.withholdingRate)));
}

export const HISTORY_RANGES = { "7j": 7, "1m": 30, "1a": 365 } as const;
export type HistoryRange = keyof typeof HISTORY_RANGES;
export const HISTORY_LABELS: Record<HistoryRange, string> = { "7j": "7 jours", "1m": "1 mois", "1a": "1 an" };

/**
 * L'évolution d'un indicateur sur une période : première et dernière valeur
 * connues dans la fenêtre, et l'écart en pourcentage. Null quand il n'y a
 * pas deux valeurs à comparer : l'écran le dit plutôt que d'inventer.
 */
export function metricChange(
  points: readonly { day: string; value: number }[],
  today: string,
  range: HistoryRange,
): { first: { day: string; value: number }; last: { day: string; value: number }; percent: number | null } | null {
  const from = addDays(today, -HISTORY_RANGES[range]);
  const inRange = points.filter((p) => p.day >= from && p.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  if (inRange.length < 2) return null;
  const first = inRange[0]!;
  const last = inRange[inRange.length - 1]!;
  return { first, last, percent: first.value === 0 ? null : Math.round(((last.value - first.value) / Math.abs(first.value)) * 100) };
}

/** Les points d'une petite courbe (0 à 200 de large, 0 à 36 de haut), la plus haute valeur en haut. */
export function sparkline(values: readonly number[], width = 200, height = 36): string {
  if (values.length < 2) return "";
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  return values
    .map((v, i) => `${((i * width) / (values.length - 1)).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`)
    .join(" ");
}
