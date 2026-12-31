import { addDays, daysBetween, isoWeek, startOfWeek } from "../../lib/time";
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

export type WeekRunGym = {
  weekStart: string;
  /** Numéro de semaine ISO (« S51 »). */
  week: number;
  runKm: number;
  gymSessions: number;
  current: boolean;
};

/**
 * Les `weeks` dernières semaines, la plus ancienne d'abord : les kilomètres de course et les
 * séances de salle de chacune (page Sport, « Volume des 12 dernières semaines »). Deux mesures
 * qui ne s'additionnent pas : le graphique les empile, chacune à sa propre échelle.
 */
export function weeklyRunGym(facts: readonly WorkoutFact[], today: string, weeks: number): WeekRunGym[] {
  const current = startOfWeek(today);
  return Array.from({ length: weeks }, (_, n) => {
    const weekStart = addDays(current, -7 * (weeks - 1 - n));
    const weekEnd = addDays(weekStart, 6);
    const inWeek = facts.filter((f) => f.day >= weekStart && f.day <= weekEnd);
    return {
      weekStart,
      week: isoWeek(weekStart),
      runKm: Math.round(inWeek.filter((f) => f.sport === "running").reduce((s, f) => s + (f.distanceM ?? 0), 0) / 100) / 10,
      gymSessions: inWeek.filter((f) => f.gym).length,
      current: weekStart === current,
    };
  });
}

/** Les derniers records en date, le plus récent d'abord (page Sport, « Records récents »). */
export function recentRecords(facts: readonly WorkoutFact[], limit = 3): PersonalRecord[] {
  return [...computeRecords(facts)].sort((a, b) => b.day.localeCompare(a.day) || a.label.localeCompare(b.label, "fr")).slice(0, limit);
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

// ── Objectif daté : compte à rebours, étapes, résultat (plan unique 43) ──

/** « dans 3 semaines et 2 jours », « demain », « aujourd'hui », « passée depuis 4 jours ». */
export function countdown(today: string, on: string): { days: number; label: string } {
  const days = daysBetween(today, on);
  if (days === 0) return { days, label: "aujourd'hui" };
  if (days === 1) return { days, label: "demain" };
  if (days === -1) return { days, label: "c'était hier" };
  if (days < 0) return { days, label: `passée depuis ${-days} jours` };
  if (days < 14) return { days, label: `dans ${days} jours` };
  const weeks = Math.floor(days / 7);
  const rest = days % 7;
  return { days, label: `dans ${weeks} semaines${rest ? ` et ${rest} jour${rest > 1 ? "s" : ""}` : ""}` };
}

/** « 1 h 45 min 12 s », « 52 min 03 s » : un temps de course se lit à la seconde. */
export function formatRaceTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return h ? `${h} h ${mm} min ${String(s).padStart(2, "0")} s` : `${mm} min ${String(s).padStart(2, "0")} s`;
}

/** Un temps officiel saisi : « 1:45:12 », « 52:03 », « 1 h 45 », « 105 » (minutes). Null si illisible. */
export function parseRaceTime(value: string): number | null {
  const text = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return null;
  const colon = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(text);
  if (colon) {
    const [, a, b, c] = colon;
    return c === undefined ? Number(a) * 60 + Number(b) : Number(a) * 3600 + Number(b) * 60 + Number(c);
  }
  if (/^\d{1,4}$/.test(text)) return Number(text) * 60 || null;
  const words = /^(?:(\d{1,3}) ?h)? ?(?:(\d{1,2}) ?(?:min|m)?)? ?(?:(\d{1,2}) ?s)?$/.exec(text);
  if (words && (words[1] || words[2] || words[3])) {
    const total = Number(words[1] ?? 0) * 3600 + Number(words[2] ?? 0) * 60 + Number(words[3] ?? 0);
    return total > 0 ? total : null;
  }
  return null;
}

/** L'allure d'un temps visé sur une distance : « 5:41 /km ». */
export function targetPace(distanceM: number, seconds: number): string {
  const perKm = Math.round(seconds / (distanceM / 1000));
  return `${Math.floor(perKm / 60)}:${String(perKm % 60).padStart(2, "0")} /km`;
}

/**
 * La cible d'une course, dans l'ordre choisi par Alex (29/12/2026) : l'allure par km d'abord (« 5:12 /km, soit
 * 52 min 00 s »), ou le temps total d'abord. Pur.
 */
export function formatRaceTarget(distanceM: number, seconds: number, display: "pace" | "total"): { main: string; other: string } {
  const pace = targetPace(distanceM, seconds);
  const total = formatRaceTime(seconds);
  return display === "pace" ? { main: pace, other: total } : { main: total, other: pace };
}

/** La même chose en une ligne : « 5:12 /km (52 min 00 s) » ou « 52 min 00 s (5:12 /km) ». */
export function raceTimeText(distanceM: number, seconds: number, display: "pace" | "total"): string {
  const { main, other } = formatRaceTarget(distanceM, seconds, display);
  return `${main} (${other})`;
}

/** Une allure saisie (« 5:12 », « 5'12 », « 5 min 12 ») en secondes par km. Null si illisible ou hors de 2 à 20 min/km. */
export function parsePace(value: string): number | null {
  const text = value
    .trim()
    .toLowerCase()
    .replace(/\s*\/\s*km$/, "")
    .trim();
  const match = /^(\d{1,2})\s*(?::|'|min|m)\s*([0-5]?\d)?\s*(?:s|"|''|sec)?$/.exec(text);
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2] ?? 0);
  return seconds >= 120 && seconds <= 1200 ? seconds : null;
}

export type GoalStep = { id: string; label: string; dueOn: string | null; distanceM: number | null; doneOn: string | null };

export type StepState = GoalStep & {
  /** Atteinte : par une séance assez longue (`itemId`), ou cochée par Alex. */
  reachedOn: string | null;
  itemId: string | null;
  state: "reached" | "late" | "pending";
};

/**
 * Les étapes d'une préparation. Une étape avec une distance est atteinte par
 * la première séance du sport de l'objectif (course à pied par défaut) d'au
 * moins cette distance, faite depuis le début de la préparation ; sinon, ou
 * en plus, Alex la coche. Une étape dont le jour est passé sans être atteinte
 * est « en retard », jamais effacée.
 */
export function stepStates(
  steps: readonly GoalStep[],
  facts: readonly WorkoutFact[],
  options: { sport: Sport | null; since: string; today: string },
): StepState[] {
  const sport = options.sport ?? "running";
  const eligible = facts
    .filter((f) => f.sport === sport && f.day >= options.since && f.day <= options.today)
    .sort((a, b) => a.day.localeCompare(b.day));
  return steps.map((step) => {
    const run = step.distanceM ? eligible.find((f) => (f.distanceM ?? 0) >= step.distanceM! * 0.97) : undefined;
    const reachedOn = step.doneOn && (!run || step.doneOn < run.day) ? step.doneOn : (run?.day ?? null);
    const state = reachedOn ? "reached" : step.dueOn && step.dueOn < options.today ? "late" : "pending";
    return { ...step, reachedOn, itemId: reachedOn && run && reachedOn === run.day ? run.itemId : null, state };
  });
}

/** La plus longue séance de la préparation, face à la distance de l'épreuve. */
export function longestSince(facts: readonly WorkoutFact[], sport: Sport | null, since: string, today: string): WorkoutFact | null {
  const s = sport ?? "running";
  return (
    facts
      .filter((f) => f.sport === s && f.day >= since && f.day <= today && f.distanceM)
      .sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0) || a.day.localeCompare(b.day))[0] ?? null
  );
}

/**
 * Où en est un objectif daté. « past » : le jour est passé sans résultat
 * trouvé ni confirmé ; il reste ouvert (Alex peut confirmer un temps fait hors
 * de SYLAS, ou abandonner).
 */
export type GoalState = "upcoming" | "today" | "past" | "achieved" | "confirmed" | "abandoned";

export function goalState(g: {
  kind: "volume" | "race";
  status: "active" | "achieved" | "abandoned";
  raceOn: string | null;
  endsOn: string | null;
  confirmed: boolean;
  today: string;
}): GoalState {
  if (g.status === "abandoned") return "abandoned";
  if (g.confirmed) return "confirmed";
  if (g.status === "achieved") return "achieved";
  const on = g.kind === "race" ? g.raceOn : g.endsOn;
  if (!on) return "upcoming";
  if (on === g.today) return "today";
  return on < g.today ? "past" : "upcoming";
}
