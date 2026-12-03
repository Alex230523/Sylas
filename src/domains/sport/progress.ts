import { addDays, daysBetween, startOfWeek } from "../../lib/time";
import { formatDistance, formatDuration, formatInteger, formatKm, SPORTS, type Sport } from "./format";

/**
 * Progrès, fonctions pures : objectifs, records, médailles, volume par
 * semaine, série de semaines actives. Elles travaillent sur des « faits » de
 * séance déjà lus en base (séances FAITES et non retirées).
 */
export type WorkoutFact = {
  itemId: string;
  /** Jour local de la séance. */
  day: string;
  sport: Sport;
  durationSeconds: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  /** Séance de salle (arrivée à la Basic-Fit, ou séance de la rotation). */
  gym: boolean;
};

// ── Objectifs ──────────────────────────────────────────────────────────

export type GoalMetric = "sessions" | "distance" | "duration";

export const GOAL_METRIC_LABELS: Record<GoalMetric, string> = {
  sessions: "séances",
  distance: "kilomètres",
  duration: "heures",
};

export type VolumeGoal = {
  sport: Sport | null;
  metric: GoalMetric;
  /** Séances, kilomètres ou heures. */
  target: number;
  startsOn: string;
  endsOn: string;
};

export type VolumeProgress = {
  value: number;
  target: number;
  /** Part atteinte, 0 à 1 (plafonnée). */
  ratio: number;
  /** Ce qu'il faudrait avoir fait aujourd'hui pour finir pile à temps. */
  expected: number;
  state: "achieved" | "ahead" | "behind" | "ended" | "upcoming";
};

/** Contribution d'une séance à un objectif, dans l'unité de l'objectif. */
export function contribution(fact: WorkoutFact, metric: GoalMetric): number {
  if (metric === "sessions") return 1;
  if (metric === "distance") return (fact.distanceM ?? 0) / 1000;
  return (fact.durationSeconds ?? 0) / 3600;
}

export function volumeProgress(goal: VolumeGoal, facts: readonly WorkoutFact[], today: string): VolumeProgress {
  const value = facts
    .filter((f) => f.day >= goal.startsOn && f.day <= goal.endsOn && f.day <= today && (!goal.sport || f.sport === goal.sport))
    .reduce((sum, f) => sum + contribution(f, goal.metric), 0);
  const total = daysBetween(goal.startsOn, goal.endsOn) + 1;
  const elapsed = Math.min(Math.max(daysBetween(goal.startsOn, today) + 1, 0), total);
  const expected = (goal.target * elapsed) / total;
  const rounded = Math.round(value * 10) / 10;
  const state: VolumeProgress["state"] =
    rounded >= goal.target
      ? "achieved"
      : today > goal.endsOn
        ? "ended"
        : today < goal.startsOn
          ? "upcoming"
          : rounded >= expected
            ? "ahead"
            : "behind";
  return {
    value: rounded,
    target: goal.target,
    ratio: Math.min(rounded / goal.target, 1),
    expected: Math.round(expected * 10) / 10,
    state,
  };
}

/** « 312 / 500 km », « 48 / 120 séances », « 12,5 / 50 heures ». */
export function formatGoalValue(metric: GoalMetric, value: number): string {
  if (metric === "sessions") return formatInteger(value);
  if (metric === "distance") return formatKm(value).replace(" km", "");
  return new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 }).format(value);
}

export type RaceGoal = { sport: Sport | null; raceOn: string; distanceM: number; targetSeconds: number | null };

/**
 * Séance qui fait office de résultat d'une course : même sport (si précisé),
 * le jour de la course ou le lendemain (heure de fin tardive), au moins 97 %
 * de la distance (la montre mesure un peu court).
 */
export function raceResult(goal: RaceGoal, facts: readonly WorkoutFact[]): WorkoutFact | null {
  return (
    facts
      .filter(
        (f) =>
          (f.day === goal.raceOn || f.day === addDays(goal.raceOn, 1)) &&
          (!goal.sport || f.sport === goal.sport) &&
          (f.distanceM ?? 0) >= goal.distanceM * 0.97,
      )
      .sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0))[0] ?? null
  );
}

// ── Records ────────────────────────────────────────────────────────────

export type RecordKind = "distance" | "duration" | "pace" | "elevation";

export type PersonalRecord = {
  kind: RecordKind;
  sport: Sport | null;
  label: string;
  value: string;
  day: string;
  itemId: string;
};

const DISTANCE_SPORTS: Sport[] = ["running", "cycling", "walking", "hiking", "swimming", "rowing"];
/** Allure retenue pour la course : sur 5 km au moins (une sortie courte et rapide n'est pas un record d'allure). */
export const PACE_MIN_DISTANCE_M = 5000;

function pace(f: WorkoutFact): number | null {
  return f.durationSeconds && f.distanceM && f.distanceM >= PACE_MIN_DISTANCE_M ? f.durationSeconds / (f.distanceM / 1000) : null;
}

function best<T>(items: readonly T[], score: (item: T) => number | null, lowerIsBetter = false): T | null {
  let winner: T | null = null;
  let winnerScore = 0;
  for (const item of items) {
    const s = score(item);
    if (s === null || s <= 0) continue;
    if (winner === null || (lowerIsBetter ? s < winnerScore : s > winnerScore)) {
      winner = item;
      winnerScore = s;
    }
  }
  return winner;
}

export function computeRecords(facts: readonly WorkoutFact[]): PersonalRecord[] {
  const records: PersonalRecord[] = [];
  for (const sport of DISTANCE_SPORTS) {
    const top = best(
      facts.filter((f) => f.sport === sport),
      (f) => f.distanceM,
    );
    if (top) {
      records.push({
        kind: "distance",
        sport,
        label: `Plus longue distance — ${SPORTS[sport].label.toLowerCase()}`,
        value: formatDistance(top.distanceM),
        day: top.day,
        itemId: top.itemId,
      });
    }
  }
  const fastest = best(
    facts.filter((f) => f.sport === "running"),
    pace,
    true,
  );
  if (fastest) {
    const perKm = Math.round(pace(fastest)!);
    records.push({
      kind: "pace",
      sport: "running",
      label: "Meilleure allure en course (5 km et plus)",
      value: `${Math.floor(perKm / 60)}:${String(perKm % 60).padStart(2, "0")} /km`,
      day: fastest.day,
      itemId: fastest.itemId,
    });
  }
  const climb = best(
    facts.filter((f) => f.sport === "cycling" || f.sport === "hiking" || f.sport === "running"),
    (f) => f.elevationGainM,
  );
  if (climb) {
    records.push({
      kind: "elevation",
      sport: climb.sport,
      label: "Plus grand dénivelé",
      value: `${formatInteger(climb.elevationGainM!)} m`,
      day: climb.day,
      itemId: climb.itemId,
    });
  }
  const longest = best(facts, (f) => f.durationSeconds);
  if (longest) {
    records.push({
      kind: "duration",
      sport: null,
      label: "Plus longue séance",
      value: formatDuration(longest.durationSeconds),
      day: longest.day,
      itemId: longest.itemId,
    });
  }
  return records;
}

/**
 * Records qu'une NOUVELLE séance bat par rapport aux séances d'avant (pour la
 * notification « Nouveau record »). Il faut au moins une séance précédente du
 * même sport : la première sortie n'est pas un record.
 */
export function recordsBeaten(fact: WorkoutFact, previous: readonly WorkoutFact[]): RecordKind[] {
  const same = previous.filter((f) => f.sport === fact.sport && f.itemId !== fact.itemId);
  if (!same.length) return [];
  const beaten: RecordKind[] = [];
  if (DISTANCE_SPORTS.includes(fact.sport) && fact.distanceM) {
    const max = Math.max(0, ...same.map((f) => f.distanceM ?? 0));
    if (max > 0 && fact.distanceM > max) beaten.push("distance");
  }
  if (fact.sport === "running") {
    const mine = pace(fact);
    const paces = same.map(pace).filter((p): p is number => p !== null);
    if (mine !== null && paces.length && mine < Math.min(...paces)) beaten.push("pace");
  }
  return beaten;
}

export const RECORD_LABELS: Record<RecordKind, string> = {
  distance: "plus longue distance",
  duration: "plus longue séance",
  pace: "meilleure allure",
  elevation: "plus grand dénivelé",
};

// ── Médailles ──────────────────────────────────────────────────────────

export type MedalFamily = "seances" | "salle" | "course" | "velo" | "marche" | "natation";

export type SportTotals = Record<MedalFamily, number>;

/** Paliers de chaque famille : séances, séances de salle, puis kilomètres. */
export const MEDAL_STEPS: Record<MedalFamily, readonly number[]> = {
  seances: [10, 50, 100, 250, 500, 1000],
  salle: [25, 100, 250, 500],
  course: [100, 500, 1000, 2500, 5000],
  velo: [500, 1000, 2500, 5000, 10000],
  marche: [100, 500, 1000, 2500],
  natation: [10, 50, 100, 250],
};

const MEDAL_UNITS: Record<MedalFamily, (n: number) => string> = {
  seances: (n) => `${formatInteger(n)} séances`,
  salle: (n) => `${formatInteger(n)} séances de salle`,
  course: (n) => `${formatInteger(n)} km de course`,
  velo: (n) => `${formatInteger(n)} km à vélo`,
  marche: (n) => `${formatInteger(n)} km de marche et de randonnée`,
  natation: (n) => `${formatInteger(n)} km de natation`,
};

export type Medal = { code: string; family: MedalFamily; step: number; label: string };

export function medalCode(family: MedalFamily, step: number): string {
  return `${family}-${step}`;
}

export function medalLabel(code: string): string {
  const [family, step] = code.split("-") as [MedalFamily, string];
  return MEDAL_UNITS[family] ? MEDAL_UNITS[family](Number(step)) : code;
}

/** Totaux des séances faites (kilomètres pour les familles de distance). */
export function sportTotals(facts: readonly WorkoutFact[]): SportTotals {
  const km = (sports: Sport[]) => facts.filter((f) => sports.includes(f.sport)).reduce((s, f) => s + (f.distanceM ?? 0), 0) / 1000;
  return {
    seances: facts.length,
    salle: facts.filter((f) => f.gym).length,
    course: km(["running"]),
    velo: km(["cycling"]),
    marche: km(["walking", "hiking"]),
    natation: km(["swimming"]),
  };
}

/** Toutes les médailles que ces totaux méritent. */
export function earnedMedals(totals: SportTotals): Medal[] {
  const out: Medal[] = [];
  for (const family of Object.keys(MEDAL_STEPS) as MedalFamily[]) {
    for (const step of MEDAL_STEPS[family]) {
      if (totals[family] >= step) out.push({ code: medalCode(family, step), family, step, label: MEDAL_UNITS[family](step) });
    }
  }
  return out;
}

/** Prochaine médaille de chaque famille et ce qui manque. */
export function nextMedals(totals: SportTotals): { family: MedalFamily; label: string; remaining: number }[] {
  return (Object.keys(MEDAL_STEPS) as MedalFamily[])
    .map((family) => {
      const step = MEDAL_STEPS[family].find((s) => totals[family] < s);
      return step === undefined ? null : { family, label: MEDAL_UNITS[family](step), remaining: step - totals[family] };
    })
    .filter((m): m is { family: MedalFamily; label: string; remaining: number } => m !== null);
}

// ── Volume par semaine et série ────────────────────────────────────────

export type WeekVolume = { weekStart: string; sessions: number; minutes: number; distanceKm: number };

/** Les `weeks` dernières semaines (lundi), la plus ancienne d'abord. */
export function weeklyVolume(facts: readonly WorkoutFact[], today: string, weeks: number): WeekVolume[] {
  const current = startOfWeek(today);
  const out: WeekVolume[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const weekStart = addDays(current, -7 * i);
    const weekEnd = addDays(weekStart, 6);
    const inWeek = facts.filter((f) => f.day >= weekStart && f.day <= weekEnd);
    out.push({
      weekStart,
      sessions: inWeek.length,
      minutes: Math.round(inWeek.reduce((s, f) => s + (f.durationSeconds ?? 0), 0) / 60),
      distanceKm: Math.round(inWeek.reduce((s, f) => s + (f.distanceM ?? 0), 0) / 100) / 10,
    });
  }
  return out;
}

/**
 * Semaines d'affilée avec au moins une séance, jusqu'à cette semaine (ou la
 * précédente si celle-ci n'a encore rien : la semaine n'est pas finie).
 */
export function activeWeekStreak(facts: readonly WorkoutFact[], today: string): number {
  const weeks = new Set(facts.map((f) => startOfWeek(f.day)));
  let week = startOfWeek(today);
  if (!weeks.has(week)) week = addDays(week, -7);
  let streak = 0;
  while (weeks.has(week)) {
    streak++;
    week = addDays(week, -7);
  }
  return streak;
}
