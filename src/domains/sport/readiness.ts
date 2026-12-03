import { addDays } from "../../lib/time";

/**
 * Forme du jour (« Séance adaptée à la forme »), fonction pure.
 *
 * Entrées : la nuit qui finit aujourd'hui, la variabilité cardiaque (VFC) et
 * le pouls au repos du jour, comparés à la moyenne des 28 jours précédents
 * (au moins 5 valeurs, sinon pas de comparaison). Sortie : un NIVEAU et des
 * RAISONS génériques, jamais un chiffre : c'est tout ce qui sort de la zone
 * santé (écran Sport, cockpit, notification sans détail ; ADR 0024 et 0028).
 *
 * Ce n'est pas un avis médical : une règle simple et prudente, réglable plus
 * tard si Alex la trouve trop sensible.
 */
export type ReadinessLevel = "good" | "fair" | "low" | "unknown";
export type ReadinessReason = "very_short_night" | "short_night" | "low_hrv" | "high_resting_hr";

export type Readiness = { level: ReadinessLevel; reasons: ReadinessReason[] };

export const READINESS_RULES = {
  /** Nuit courte, très courte (heures de sommeil). */
  shortNightHours: 6,
  veryShortNightHours: 5,
  /** VFC sous 80 % de la moyenne. */
  lowHrvRatio: 0.8,
  /** Pouls au repos au moins 5 bpm au-dessus de la moyenne. */
  highRestingHrDelta: 5,
  baselineDays: 28,
  minBaselineValues: 5,
} as const;

export const READINESS_LABELS: Record<ReadinessLevel, string> = {
  good: "Bonne forme",
  fair: "Forme moyenne",
  low: "Forme basse",
  unknown: "Pas de mesure ce matin",
};

export const READINESS_REASON_LABELS: Record<ReadinessReason, string> = {
  very_short_night: "nuit très courte",
  short_night: "nuit courte",
  low_hrv: "récupération en baisse",
  high_resting_hr: "pouls au repos plus haut que d'habitude",
};

type DayValue = { day: string; value: number };

function baseline(values: readonly DayValue[], today: string): number | null {
  const from = addDays(today, -READINESS_RULES.baselineDays);
  const window = values.filter((v) => v.day >= from && v.day < today).map((v) => v.value);
  if (window.length < READINESS_RULES.minBaselineValues) return null;
  return window.reduce((a, b) => a + b, 0) / window.length;
}

export function computeReadiness(input: {
  today: string;
  /** Heures de sommeil par nuit (jour du réveil). */
  sleep: readonly DayValue[];
  hrv: readonly DayValue[];
  restingHr: readonly DayValue[];
}): Readiness {
  const { today } = input;
  const night = input.sleep.find((s) => s.day === today)?.value ?? null;
  const hrvToday = input.hrv.find((v) => v.day === today)?.value ?? null;
  const rhrToday = input.restingHr.find((v) => v.day === today)?.value ?? null;
  if (night === null && hrvToday === null && rhrToday === null) return { level: "unknown", reasons: [] };

  const reasons: ReadinessReason[] = [];
  if (night !== null && night < READINESS_RULES.veryShortNightHours) reasons.push("very_short_night");
  else if (night !== null && night < READINESS_RULES.shortNightHours) reasons.push("short_night");
  const hrvBase = baseline(input.hrv, today);
  if (hrvToday !== null && hrvBase !== null && hrvToday < hrvBase * READINESS_RULES.lowHrvRatio) reasons.push("low_hrv");
  const rhrBase = baseline(input.restingHr, today);
  if (rhrToday !== null && rhrBase !== null && rhrToday >= rhrBase + READINESS_RULES.highRestingHrDelta) reasons.push("high_resting_hr");

  const level: ReadinessLevel =
    reasons.includes("very_short_night") || reasons.length >= 2 ? "low" : reasons.length === 1 ? "fair" : "good";
  return { level, reasons };
}

/** Version allégée générale, quand la séance prévue n'a pas la sienne. */
export const DEFAULT_LIGHT_SESSION =
  "Garde les mouvements de la séance avec une série de moins, reste loin de l'échec, ou remplace-la par 30 minutes de mobilité.";

export function readinessSuggestsLight(level: ReadinessLevel): boolean {
  return level === "fair" || level === "low";
}

export function describeReadiness(readiness: Readiness): string {
  const label = READINESS_LABELS[readiness.level];
  if (!readiness.reasons.length) return label;
  return `${label} : ${readiness.reasons.map((r) => READINESS_REASON_LABELS[r]).join(", ")}`;
}
