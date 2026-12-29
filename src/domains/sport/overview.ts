import { addDays, startOfWeek } from "../../lib/time";
import type { Sport } from "./format";
import type { WorkoutFact } from "./progress";

/**
 * Aperçu du sport (plan unique 39) : ce qui se calcule sans la base. Les
 * chiffres viennent des seules séances faites ; ce qui n'a pas été mesuré
 * (distance, dénivelé, durée) est dit absent, jamais compté comme zéro.
 */

export const SPORT_SECTIONS = { salle: "Salle", course: "Course", calisthenie: "Calisthénie", trek: "Trek", autres: "Autres" } as const;
export type SportSection = keyof typeof SPORT_SECTIONS;
export const SECTION_IDS = Object.keys(SPORT_SECTIONS) as [SportSection, ...SportSection[]];

const GYM_SPORTS: readonly Sport[] = ["strength", "hiit", "cardio", "yoga"];

/**
 * Où une séance se range : la salle (rotation, arrivée, sports de salle), la course, la calisthénie, le trek
 * (randonnée), le reste. La calisthénie est une activité à part (29/12/2026) : ni une séance de la rotation, ni
 * une course, même faite à la salle.
 */
export function sectionOf(fact: Pick<WorkoutFact, "sport" | "gym">): SportSection {
  if (fact.sport === "calisthenics") return "calisthenie";
  if (fact.gym || GYM_SPORTS.includes(fact.sport)) return "salle";
  if (fact.sport === "running") return "course";
  if (fact.sport === "hiking") return "trek";
  return "autres";
}

export const PERIODS = [7, 28, 90] as const;
export type Period = (typeof PERIODS)[number];
export function parsePeriod(raw: string | undefined): Period {
  const n = Number(raw);
  return (PERIODS as readonly number[]).includes(n) ? (n as Period) : 28;
}

export type PeriodStats = {
  sessions: number;
  activeDays: number;
  /** Somme des durées connues ; `missingDuration` séances n'en ont pas. */
  durationSeconds: number;
  missingDuration: number;
  /** null : aucune séance de la période n'a de distance mesurée. */
  distanceM: number | null;
  /** null : aucun dénivelé mesuré. */
  elevationM: number | null;
  /** Séances par semaine, sur la période. */
  perWeek: number;
  /** Semaines (du lundi) avec au moins une séance, sur les semaines touchées par la période. */
  activeWeeks: number;
  weeks: number;
};

function weeksBetween(from: string, to: string): string[] {
  const weeks: string[] = [];
  for (let week = startOfWeek(from); week <= to; week = addDays(week, 7)) weeks.push(week);
  return weeks;
}

export function periodStats(facts: readonly WorkoutFact[], from: string, to: string): PeriodStats {
  const inside = facts.filter((f) => f.day >= from && f.day <= to);
  const withDistance = inside.filter((f) => f.distanceM !== null && f.distanceM > 0);
  const withElevation = inside.filter((f) => f.elevationGainM !== null && f.elevationGainM > 0);
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
  const weeks = weeksBetween(from, to);
  const activeWeeks = new Set(inside.map((f) => startOfWeek(f.day)));
  return {
    sessions: inside.length,
    activeDays: new Set(inside.map((f) => f.day)).size,
    durationSeconds: inside.reduce((s, f) => s + (f.durationSeconds ?? 0), 0),
    missingDuration: inside.filter((f) => f.durationSeconds === null).length,
    distanceM: withDistance.length ? withDistance.reduce((s, f) => s + f.distanceM!, 0) : null,
    elevationM: withElevation.length ? withElevation.reduce((s, f) => s + f.elevationGainM!, 0) : null,
    perWeek: Math.round((inside.length / days) * 7 * 10) / 10,
    activeWeeks: weeks.filter((w) => activeWeeks.has(w)).length,
    weeks: weeks.length,
  };
}

export type Change = { current: number; previous: number; percent: number | null } | null;

/** L'écart avec la période d'avant, seulement s'il y a de quoi comparer des deux côtés. */
function change(current: number | null, previous: number | null): Change {
  if (current === null || previous === null) return null;
  return { current, previous, percent: previous > 0 ? Math.round(((current - previous) / previous) * 100) : null };
}

export type PlanCheck = {
  /** Jours d'entraînement prévus (réglages de Sport) dans la période, jusqu'à aujourd'hui. */
  planned: number;
  /** Jours prévus où une séance a été faite. */
  done: number;
  /** Jours prévus sans séance. */
  missed: number;
  /** Séances faites un jour non prévu. */
  extra: number;
  /** Arrivées à la salle pas encore confirmées. */
  pending: number;
};

/** Prévu et réalisé ne se confondent pas : un jour d'entraînement prévu n'est « fait » que par une séance faite ce jour-là. */
export function planCheck(
  facts: readonly WorkoutFact[],
  trainingWeekdays: readonly number[],
  from: string,
  to: string,
  pendingDays: readonly string[],
): PlanCheck {
  const doneDays = new Set(facts.filter((f) => f.day >= from && f.day <= to).map((f) => f.day));
  let planned = 0;
  let done = 0;
  const plannedDays = new Set<string>();
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const weekday = ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    if (!trainingWeekdays.includes(weekday)) continue;
    planned++;
    plannedDays.add(day);
    if (doneDays.has(day)) done++;
  }
  const extra = facts.filter((f) => f.day >= from && f.day <= to && !plannedDays.has(f.day)).length;
  return { planned, done, missed: planned - done, extra, pending: pendingDays.filter((d) => d >= from && d <= to).length };
}

export type Overview = {
  period: Period;
  from: string;
  to: string;
  current: PeriodStats;
  previous: PeriodStats;
  progression: { duration: Change; distance: Change; sessions: Change };
  plan: PlanCheck;
  bySection: Record<SportSection, PeriodStats>;
};

/** L'aperçu d'une période qui finit aujourd'hui, comparée à la période d'avant de même longueur. */
export function overview(
  facts: readonly WorkoutFact[],
  period: Period,
  today: string,
  trainingWeekdays: readonly number[],
  pendingDays: readonly string[] = [],
): Overview {
  const from = addDays(today, -(period - 1));
  const before = { from: addDays(from, -period), to: addDays(from, -1) };
  const current = periodStats(facts, from, today);
  const previous = periodStats(facts, before.from, before.to);
  const bySection = Object.fromEntries(
    SECTION_IDS.map((s) => [
      s,
      periodStats(
        facts.filter((f) => sectionOf(f) === s),
        from,
        today,
      ),
    ]),
  ) as Record<SportSection, PeriodStats>;
  return {
    period,
    from,
    to: today,
    current,
    previous,
    progression: {
      duration: change(current.durationSeconds, previous.sessions ? previous.durationSeconds : null),
      distance: change(current.distanceM, previous.distanceM),
      sessions: change(current.sessions, previous.sessions || null),
    },
    plan: planCheck(facts, trainingWeekdays, from, today, pendingDays),
    bySection,
  };
}
