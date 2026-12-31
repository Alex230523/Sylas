import { addDays } from "../../lib/time";
import type { WorkoutFact } from "./progress";

/**
 * Bilan du mois (refonte du 30/12/2026, lot 5) : les chiffres du mois, face au mois d'avant sur le même
 * nombre de jours — comparer vingt jours à un mois entier ferait toujours paraître le mois en cours faible.
 * Les trois premiers jours d'un mois, le bilan est celui du mois qui vient de finir. Fonctions pures.
 */
export type MonthFigures = {
  sessions: number;
  activeDays: number;
  minutes: number;
  gymSessions: number;
  runs: number;
  runKm: number;
  /** La plus longue sortie de course, en kilomètres ; null sans course. */
  longestRunKm: number | null;
};

export type MonthSummary = {
  /** Premier jour du mois du bilan (AAAA-MM-01) et dernier jour compté. */
  from: string;
  to: string;
  /** « décembre 2026 ». */
  label: string;
  /** Vrai quand le mois du bilan est fini. */
  complete: boolean;
  current: MonthFigures;
  previous: MonthFigures;
  previousLabel: string;
};

const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (day: string) => MONTH.format(new Date(`${day}T12:00:00Z`));
const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;
const lastOfMonth = (day: string) => {
  const [y, m] = [Number(day.slice(0, 4)), Number(day.slice(5, 7))];
  return `${day.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const round1 = (n: number) => Math.round(n * 10) / 10;

export function monthFigures(facts: readonly WorkoutFact[], from: string, to: string): MonthFigures {
  const list = facts.filter((f) => f.day >= from && f.day <= to);
  const runs = list.filter((f) => f.sport === "running");
  const longest = Math.max(0, ...runs.map((f) => f.distanceM ?? 0));
  return {
    sessions: list.length,
    activeDays: new Set(list.map((f) => f.day)).size,
    minutes: Math.round(list.reduce((s, f) => s + (f.durationSeconds ?? 0), 0) / 60),
    gymSessions: list.filter((f) => f.gym).length,
    runs: runs.length,
    runKm: round1(runs.reduce((s, f) => s + (f.distanceM ?? 0), 0) / 1000),
    longestRunKm: longest > 0 ? round1(longest / 1000) : null,
  };
}

/** Nombre de jours, au début d'un mois, pendant lesquels le bilan reste celui du mois d'avant. */
export const MONTH_GRACE_DAYS = 3;

export function monthSummary(facts: readonly WorkoutFact[], today: string): MonthSummary {
  const dayOfMonth = Number(today.slice(8, 10));
  const complete = dayOfMonth <= MONTH_GRACE_DAYS;
  const from = complete ? firstOfMonth(addDays(firstOfMonth(today), -1)) : firstOfMonth(today);
  const to = complete ? lastOfMonth(from) : today;
  const previousFrom = firstOfMonth(addDays(from, -1));
  const previousEnd = lastOfMonth(previousFrom);
  // Même nombre de jours que le mois du bilan ; un mois fini se compare au mois d'avant entier.
  const span = addDays(previousFrom, Number(to.slice(8, 10)) - 1);
  const previousTo = complete || span > previousEnd ? previousEnd : span;
  return {
    from,
    to,
    label: monthLabel(from),
    complete,
    current: monthFigures(facts, from, to),
    previous: monthFigures(facts, previousFrom, previousTo),
    previousLabel: monthLabel(previousFrom),
  };
}

/** « + 3 », « − 2 », « = » : l'écart d'un chiffre avec le mois d'avant, pour l'afficher à côté. */
export function delta(current: number, previous: number, digits = 0): string {
  const d = Math.round((current - previous) * 10 ** digits) / 10 ** digits;
  if (d === 0) return "=";
  return `${d > 0 ? "+" : "−"} ${Math.abs(d).toLocaleString("fr-BE", { maximumFractionDigits: digits })}`;
}
