/**
 * Règles de récurrence des tâches et des échéances : un sous-ensemble de
 * RRULE (RFC 5545), assez pour « chaque jour », « tous les lundis », « tous
 * les 3 mois », « tous les 10 ans » (carte d'identité).
 *
 * Fichier pur et sans dépendance : utilisable dans le navigateur (aperçu de
 * la saisie rapide) comme dans le cœur. Le calcul des dates est dans
 * recurrence.ts.
 */
export const WEEKDAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];

const DAY = "(?:MO|TU|WE|TH|FR|SA|SU)";
export const RECURRENCE_RE = new RegExp(
  `^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(?:;INTERVAL=([1-9]\\d{0,2}))?(?:;BYDAY=(${DAY}(?:,${DAY}){0,6}))?$`,
);

export type Recurrence = { freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY"; interval: number; byDay: WeekdayCode[] };

/** Lit une règle ; `null` si elle sort du sous-ensemble pris en charge. */
export function parseRecurrence(rule: string): Recurrence | null {
  const m = RECURRENCE_RE.exec(rule);
  if (!m) return null;
  const freq = m[1] as Recurrence["freq"];
  const byDay = m[3] ? (m[3].split(",") as WeekdayCode[]) : [];
  // BYDAY n'a de sens ici que pour une règle hebdomadaire (« tous les lundis »).
  if (byDay.length && freq !== "WEEKLY") return null;
  if (new Set(byDay).size !== byDay.length) return null;
  return { freq, interval: m[2] ? Number(m[2]) : 1, byDay };
}

/** Écrit une règle dans sa forme canonique. */
export function formatRecurrence(r: Recurrence): string {
  const parts = [`FREQ=${r.freq}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.byDay.length) parts.push(`BYDAY=${[...r.byDay].sort((a, b) => WEEKDAY_CODES.indexOf(a) - WEEKDAY_CODES.indexOf(b)).join(",")}`);
  return parts.join(";");
}

export const WEEKDAY_NAMES: Record<WeekdayCode, string> = {
  MO: "lundi",
  TU: "mardi",
  WE: "mercredi",
  TH: "jeudi",
  FR: "vendredi",
  SA: "samedi",
  SU: "dimanche",
};

/** « chaque jour », « tous les lundis », « toutes les 2 semaines (lundi, jeudi) », « tous les 10 ans ». */
export function describeRecurrence(rule: string | null | undefined): string {
  if (!rule) return "";
  const r = parseRecurrence(rule);
  if (!r) return rule;
  const n = r.interval;
  switch (r.freq) {
    case "DAILY":
      return n === 1 ? "chaque jour" : `tous les ${n} jours`;
    case "WEEKLY": {
      const days = r.byDay.map((d) => WEEKDAY_NAMES[d]);
      if (n === 1 && days.length === 1) return `tous les ${days[0]}s`;
      const base = n === 1 ? "chaque semaine" : `toutes les ${n} semaines`;
      return days.length ? `${base} (${days.join(", ")})` : base;
    }
    case "MONTHLY":
      return n === 1 ? "chaque mois" : `tous les ${n} mois`;
    case "YEARLY":
      return n === 1 ? "chaque année" : `tous les ${n} ans`;
  }
}
