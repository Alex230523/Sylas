import { z } from "zod";
import { addDays, startOfWeek, weekdayOf } from "../../lib/time";
import { SPORT_IDS, sportLabel, type Sport } from "../sport/format";

/**
 * Fonctions pures du journal et des habitudes : humeur, fréquence d'une
 * habitude, séries, coches automatiques. Sans dépendance à Node.
 */
export const MOODS = ["Difficile", "Bof", "Correcte", "Bonne", "Excellente"] as const;

export function moodLabel(mood: number | null | undefined): string | null {
  return mood && mood >= 1 && mood <= 5 ? MOODS[mood - 1]! : null;
}

// ── Habitudes ──────────────────────────────────────────────────────────

export type HabitFrequency = "daily" | "weekdays" | "weekly";

export type HabitSchedule = {
  frequency: HabitFrequency;
  /** 1 = lundi … 7 = dimanche (fréquence « weekdays »). */
  weekdays: readonly number[];
  /** Fréquence « weekly » : N fois par semaine, n'importe quel jour. */
  timesPerWeek: number | null;
};

const WEEKDAY_SHORT = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."] as const;

export function describeFrequency(habit: HabitSchedule): string {
  if (habit.frequency === "daily") return "chaque jour";
  if (habit.frequency === "weekly") return `${habit.timesPerWeek ?? 1} fois par semaine`;
  return [...habit.weekdays]
    .sort((a, b) => a - b)
    .map((d) => WEEKDAY_SHORT[d - 1] ?? "?")
    .join(", ");
}

/** Le jour compte-t-il pour cette habitude ? (une habitude « N fois par semaine » se coche n'importe quel jour.) */
export function isScheduledOn(habit: HabitSchedule, day: string): boolean {
  if (habit.frequency === "weekdays") return habit.weekdays.includes(weekdayOf(day) + 1);
  return true;
}

/** Coches de la semaine du jour donné, pour une habitude « N fois par semaine ». */
export function weekCount(doneDays: ReadonlySet<string>, day: string): number {
  const monday = startOfWeek(day);
  let n = 0;
  for (let i = 0; i < 7; i++) if (doneDays.has(addDays(monday, i))) n++;
  return n;
}

/**
 * Série en cours :
 * - chaque jour / certains jours : jours prévus d'affilée cochés, jusqu'à
 *   aujourd'hui (ou hier, si aujourd'hui n'est pas encore coché) ;
 * - N fois par semaine : semaines d'affilée où la cible est atteinte (la
 *   semaine en cours compte dès qu'elle l'atteint).
 */
export function habitStreak(
  habit: HabitSchedule,
  doneDays: ReadonlySet<string>,
  today: string,
): { value: number; unit: "jours" | "semaines" } {
  if (habit.frequency === "weekly") {
    const target = habit.timesPerWeek ?? 1;
    let week = startOfWeek(today);
    let streak = weekCount(doneDays, week) >= target ? 1 : 0;
    week = addDays(week, -7);
    while (weekCount(doneDays, week) >= target) {
      streak++;
      week = addDays(week, -7);
    }
    return { value: streak, unit: "semaines" };
  }
  let day = doneDays.has(today) ? today : addDays(today, -1);
  let streak = 0;
  // 400 jours au plus : une série plus longue s'affiche « 400+ » sans tout relire.
  for (let guard = 0; guard < 400; guard++, day = addDays(day, -1)) {
    if (!isScheduledOn(habit, day)) continue;
    if (!doneDays.has(day)) break;
    streak++;
  }
  return { value: streak, unit: "jours" };
}

/** Une série accordée : « 1 jour », « 12 jours », « 1 semaine ». */
export function describeStreak(streak: { value: number; unit: "jours" | "semaines" }): string {
  const singular = streak.unit === "jours" ? "jour" : "semaine";
  return `${streak.value} ${streak.value > 1 ? streak.unit : singular}`;
}

/** Taux de réussite sur les `days` derniers jours prévus (0 à 1), null s'il n'y en a aucun. */
export function completionRate(habit: HabitSchedule, doneDays: ReadonlySet<string>, today: string, days: number): number | null {
  if (habit.frequency === "weekly") {
    const target = habit.timesPerWeek ?? 1;
    const weeks = Math.max(1, Math.round(days / 7));
    let met = 0;
    let week = startOfWeek(today);
    for (let i = 0; i < weeks; i++, week = addDays(week, -7)) if (weekCount(doneDays, week) >= target) met++;
    return met / weeks;
  }
  let scheduled = 0;
  let done = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(today, -i);
    if (!isScheduledOn(habit, day)) continue;
    scheduled++;
    if (doneDays.has(day)) done++;
  }
  return scheduled ? done / scheduled : null;
}

// ── Coches automatiques ────────────────────────────────────────────────

export const autoRuleSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("workout"),
    /** Sport précis, ou n'importe quelle séance. */
    sport: z.enum(SPORT_IDS).nullable().default(null),
    minMinutes: z.number().int().min(0).max(600).default(0),
  }),
  z.object({ kind: z.literal("sleep"), minHours: z.number().min(1).max(14) }),
  z.object({ kind: z.literal("steps"), min: z.number().int().min(100).max(100_000) }),
  z.object({ kind: z.literal("mindful"), minMinutes: z.number().int().min(1).max(240) }),
]);
export type AutoRule = z.infer<typeof autoRuleSchema>;

/** Ce que SYLAS sait d'une journée pour cocher seul (mesures lues dans le worker, jamais affichées ici). */
export type DayFacts = {
  workouts: { sport: Sport; minutes: number }[];
  sleepHours: number | null;
  steps: number | null;
  mindfulMinutes: number | null;
};

export function autoRuleMet(rule: AutoRule, facts: DayFacts): boolean {
  switch (rule.kind) {
    case "workout":
      return facts.workouts.some((w) => (!rule.sport || w.sport === rule.sport) && w.minutes >= rule.minMinutes);
    case "sleep":
      return facts.sleepHours !== null && facts.sleepHours >= rule.minHours;
    case "steps":
      return facts.steps !== null && facts.steps >= rule.min;
    case "mindful":
      return facts.mindfulMinutes !== null && facts.mindfulMinutes >= rule.minMinutes;
  }
}

/** Mesures de santé dont la règle a besoin (le worker ne déchiffre que celles-là). */
export function ruleNeedsHealth(rule: AutoRule): boolean {
  return rule.kind !== "workout";
}

export function describeAutoRule(rule: AutoRule | null): string | null {
  if (!rule) return null;
  switch (rule.kind) {
    case "workout": {
      const what = rule.sport ? `une séance de ${sportLabel(rule.sport).toLowerCase()}` : "une séance de sport";
      return `cochée seule après ${what}${rule.minMinutes ? ` d'au moins ${rule.minMinutes} min` : ""}`;
    }
    case "sleep":
      return `cochée seule après une nuit d'au moins ${String(rule.minHours).replace(".", ",")} h`;
    case "steps":
      return `cochée seule à partir de ${new Intl.NumberFormat("fr-BE").format(rule.min)} pas`;
    case "mindful":
      return `cochée seule après ${rule.minMinutes} min de pleine conscience`;
  }
}

/** Libellé court d'un jour pour le journal : « jeudi 3 décembre 2026 ». */
export function longDay(day: string): string {
  return new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

/** Titre de l'élément d'une entrée : « Journal du 3 décembre 2026 » (rien d'intime : seule la date). */
export function entryTitle(day: string): string {
  const date = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );
  return `Journal du ${date}`;
}

// ── Mesures (plan unique 23) ───────────────────────────────────────────

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Ce qu'une habitude mesure, et la cible qu'Alex a configurée (jamais une cible imposée) :
 * des pages lues, des minutes (notées, ou lues dans Apple Santé pour la pleine conscience),
 * ou l'heure du dernier écran (« plus d'écran après 23 h »).
 */
export const measureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pages"), target: z.number().int().min(1).max(2000) }),
  z.object({
    kind: z.literal("minutes"),
    target: z.number().int().min(1).max(600),
    source: z.enum(["saisie", "apple_sante"]).default("saisie"),
  }),
  z.object({ kind: z.literal("bedtime"), target: z.string().regex(TIME, "heure au format HH:MM") }),
]);
export type HabitMeasure = z.infer<typeof measureSchema>;

/**
 * L'heure du dernier écran se range sur la soirée qu'elle termine, en minutes depuis minuit ce
 * jour-là : 23:20 vaut 1400, et 00:15 (avant midi, donc la nuit suivante) vaut 1455.
 */
export function bedtimeValue(time: string): number {
  if (!TIME.test(time)) throw new Error(`heure invalide : ${time}`);
  const [h, m] = time.split(":").map(Number) as [number, number];
  return h * 60 + m + (h < 12 ? 1440 : 0);
}

/** « 23 h 20 », « 00 h 15 ». */
export function formatBedtime(value: number): string {
  const v = Math.round(value) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")} h ${String(v % 60).padStart(2, "0")}`;
}

export function measureTarget(measure: HabitMeasure): number {
  return measure.kind === "bedtime" ? bedtimeValue(measure.target) : measure.target;
}

/** Une valeur mesurée : faite (cible tenue), à moitié (un peu, pas assez) ou manquée (rien, ou trop tard). */
export function measureState(measure: HabitMeasure, value: number): "done" | "partial" | "missed" {
  const target = measureTarget(measure);
  if (measure.kind === "bedtime") return value <= target ? "done" : "missed";
  return value >= target ? "done" : value > 0 ? "partial" : "missed";
}

/** « 10 pages », « 15 min (Apple Santé) », « plus d'écran après 23 h 00 ». */
export function describeMeasure(measure: HabitMeasure): string {
  if (measure.kind === "pages") return `${measure.target} page${measure.target > 1 ? "s" : ""}`;
  if (measure.kind === "minutes") return `${measure.target} min${measure.source === "apple_sante" ? " (Apple Santé)" : ""}`;
  return `plus d'écran après ${formatBedtime(bedtimeValue(measure.target))}`;
}

/** Une valeur dans son unité : « 5 pages », « 12 min », « 00 h 15 ». */
export function formatMeasureValue(measure: HabitMeasure, value: number): string {
  if (measure.kind === "bedtime") return formatBedtime(value);
  const n = Math.round(value * 10) / 10;
  const text = String(n).replace(".", ",");
  return measure.kind === "pages" ? `${text} page${n > 1 ? "s" : ""}` : `${text} min`;
}

// ── Historique des habitudes (lot 14B, fenêtre « Historique » ; plan unique 23) ──

export const HABIT_PERIODS = { "14j": "14 jours", mois: "Mois", annee: "Année" } as const;
export type HabitPeriod = keyof typeof HABIT_PERIODS;

/**
 * L'état d'une case : faite, à moitié, manquée, pas prévue, mesure absente (une habitude mesurée
 * sans rien de noté ce jour-là : on ne sait pas, ce n'est pas un échec), ou à venir (mois en cours).
 */
export type HabitCellState = "done" | "partial" | "missed" | "off" | "absent" | "upcoming";

export type HabitCell = {
  label: string;
  title: string;
  state: HabitCellState;
  /** Sur l'année : la part tenue du mois (à moitié compte pour moitié), sur les jours observés. */
  rate: number | null;
  /** La valeur mesurée (un jour), ou la moyenne du mois (l'année) ; null sans mesure. */
  value: number | null;
};

/** Ce qu'on sait d'une habitude jour par jour : ses coches (faite ou décochée exprès) et ses mesures. */
export type HabitObservations = {
  checks: ReadonlyMap<string, boolean>;
  values: ReadonlyMap<string, number>;
  measure: HabitMeasure | null;
};

export const STATE_TEXT: Record<HabitCellState, string> = {
  done: "fait",
  partial: "à moitié",
  missed: "pas fait",
  off: "pas prévu",
  absent: "mesure absente",
  upcoming: "à venir",
};

/**
 * L'état d'un jour. Une valeur mesurée décide (sauf une coche « faite » d'Alex, qui l'emporte) ;
 * sans valeur, la coche ; sans rien, une habitude mesurée a sa « mesure absente », une habitude
 * à cocher est « pas faite » (comme avant). Un jour non prévu fait reste fait.
 */
export function dayState(habit: HabitSchedule, day: string, data: HabitObservations, today: string): HabitCellState {
  if (day > today) return "upcoming";
  const check = data.checks.get(day);
  const value = data.values.get(day);
  const fromValue = data.measure && value !== undefined ? measureState(data.measure, value) : null;
  const state: HabitCellState =
    check === true ? "done" : fromValue ? fromValue : check === false ? "missed" : data.measure ? "absent" : "missed";
  if (!isScheduledOn(habit, day) && state !== "done") return "off";
  return state;
}

/** Les jours d'une période : 14 jours glissants, le mois civil en cours (jours à venir compris), ou les douze derniers mois. */
export function periodDays(period: HabitPeriod, today: string): string[] {
  if (period === "14j") return Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const [y, m] = today.split("-").map(Number) as [number, number];
  const first = period === "mois" ? `${today.slice(0, 7)}-01` : `${m === 12 ? y : y - 1}-${String((m % 12) + 1).padStart(2, "0")}-01`;
  const last = period === "mois" ? `${today.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` : today;
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

const MONTH_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

const shortDate = (day: string) => `${Number(day.slice(8))} ${MONTH_SHORT[Number(day.slice(5, 7)) - 1]}`;

/** La part tenue sur des jours observés : faite compte 1, à moitié ½ ; les jours sans mesure ni prévision n'y entrent pas. */
function rateOf(states: readonly HabitCellState[]): number | null {
  const observed = states.filter((s) => s === "done" || s === "partial" || s === "missed").length;
  if (!observed) return null;
  return (states.filter((s) => s === "done").length + states.filter((s) => s === "partial").length / 2) / observed;
}

const average = (values: readonly number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/**
 * Les cases d'une habitude sur la période : un jour par case sur 14 jours et sur le mois (à venir
 * compris) ; un mois par case sur l'année, avec sa part tenue (« à moitié » entre un et deux tiers)
 * et la moyenne de ce qui a été mesuré.
 */
export function habitCells(habit: HabitSchedule, data: HabitObservations, today: string, period: HabitPeriod): HabitCell[] {
  const days = periodDays(period, today);
  if (period !== "annee") {
    return days.map((day) => {
      const state = dayState(habit, day, data, today);
      const value = data.values.get(day) ?? null;
      return {
        label: String(Number(day.slice(8))),
        title: `${shortDate(day)} : ${STATE_TEXT[state]}${value !== null && data.measure ? ` (${formatMeasureValue(data.measure, value)})` : ""}`,
        state,
        rate: null,
        value,
      };
    });
  }
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  return months.map((month) => {
    const inMonth = days.filter((d) => d.startsWith(month));
    const states = inMonth.map((d) => dayState(habit, d, data, today));
    const rate = rateOf(states);
    const value = average(inMonth.flatMap((d) => (data.values.has(d) ? [data.values.get(d)!] : [])));
    const label = MONTH_SHORT[Number(month.slice(5)) - 1]!;
    const absent = states.filter((s) => s === "absent").length;
    return {
      label,
      title: `${label} ${month.slice(0, 4)} : ${rate === null ? (absent ? "aucune mesure" : "rien de prévu") : `${Math.round(rate * 100)} %`}${
        absent && rate !== null ? `, ${absent} jour${absent > 1 ? "s" : ""} sans mesure` : ""
      }`,
      state: rate === null ? (absent ? "absent" : "off") : rate >= 2 / 3 ? "done" : rate >= 1 / 3 ? "partial" : "missed",
      rate,
      value,
    };
  });
}

export type HabitStats = {
  /** Part tenue sur les jours observés de la période (null : rien d'observé). */
  rate: number | null;
  done: number;
  partial: number;
  missed: number;
  /** Jours prévus sans mesure (habitude mesurée) : ni réussis ni manqués. */
  absent: number;
  /** La plus longue série de la période (pas la série en cours). */
  bestRun: { value: number; unit: "jours" | "semaines" };
  /** Moyenne des valeurs mesurées sur la période, et sur combien de jours. */
  average: number | null;
  measured: number;
  /** Jours mesurés où la cible est tenue. */
  met: number;
};

/** Ce qu'on peut vérifier d'une habitude sur la période : chaque nombre se recompte dans la grille. */
export function habitStats(habit: HabitSchedule, data: HabitObservations, today: string, period: HabitPeriod): HabitStats {
  const days = periodDays(period, today).filter((d) => d <= today);
  const states = days.map((d) => dayState(habit, d, data, today));
  const count = (s: HabitCellState) => states.filter((x) => x === s).length;
  const values = days.flatMap((d) => (data.values.has(d) ? [data.values.get(d)!] : []));
  let bestRun: HabitStats["bestRun"];
  if (habit.frequency === "weekly") {
    const target = habit.timesPerWeek ?? 1;
    const done = new Set(days.filter((_, i) => states[i] === "done"));
    let run = 0;
    let best = 0;
    for (let week = startOfWeek(days[0]!); week <= today; week = addDays(week, 7)) {
      run = weekCount(done, week) >= target ? run + 1 : 0;
      best = Math.max(best, run);
    }
    bestRun = { value: best, unit: "semaines" };
  } else {
    let run = 0;
    let best = 0;
    for (const [i, day] of days.entries()) {
      if (!isScheduledOn(habit, day) && states[i] !== "done") continue;
      run = states[i] === "done" ? run + 1 : 0;
      best = Math.max(best, run);
    }
    bestRun = { value: best, unit: "jours" };
  }
  return {
    rate: rateOf(states),
    done: count("done"),
    partial: count("partial"),
    missed: count("missed"),
    absent: count("absent"),
    bestRun,
    average: average(values),
    measured: values.length,
    met: data.measure ? values.filter((v) => measureState(data.measure!, v) === "done").length : 0,
  };
}

/** Les jours faits (coche, ou cible mesurée tenue) : la série en cours se compte sur eux. */
export function doneDaysOf(data: HabitObservations): Set<string> {
  const done = new Set<string>();
  for (const [day, value] of data.values) if (data.measure && measureState(data.measure, value) === "done") done.add(day);
  for (const [day, checked] of data.checks) if (checked) done.add(day);
  return done;
}

/** Le titre de la période : « les 14 derniers jours », « décembre 2026 », « les 12 derniers mois ». */
export function periodTitle(period: HabitPeriod, today: string): string {
  if (period === "14j") return "les 14 derniers jours";
  if (period === "annee") return "les 12 derniers mois";
  return new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${today.slice(0, 7)}-15T12:00:00Z`),
  );
}
