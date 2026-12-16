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

// ── Historique des habitudes (lot 14B, fenêtre « Historique ») ─────────

export const HABIT_PERIODS = { "14j": "14 jours", mois: "Mois", annee: "Année" } as const;
export type HabitPeriod = keyof typeof HABIT_PERIODS;

export type HabitCell = { label: string; title: string; state: "done" | "missed" | "off" | "partial"; rate: number | null };

const MONTH_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/**
 * Les cases d'une habitude sur la période : un jour par case sur 14 ou 30
 * jours ; un mois par case sur l'année (avec son taux, « à moitié » entre
 * un tiers et deux tiers des jours prévus).
 */
export function habitCells(habit: HabitSchedule, doneDays: ReadonlySet<string>, today: string, period: HabitPeriod): HabitCell[] {
  if (period !== "annee") {
    const count = period === "14j" ? 14 : 30;
    return Array.from({ length: count }, (_, i) => {
      const day = addDays(today, i - count + 1);
      const scheduled = isScheduledOn(habit, day);
      const done = doneDays.has(day);
      return {
        label: String(Number(day.slice(8))),
        title: `${day} : ${done ? "fait" : scheduled ? "pas fait" : "pas prévu"}`,
        state: done ? "done" : scheduled ? "missed" : "off",
        rate: null,
      };
    });
  }
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => {
    const month = ((m - 12 + i + 12 * 2) % 12) + 1;
    const year = y - (month > m ? 1 : 0);
    const first = `${year}-${String(month).padStart(2, "0")}-01`;
    let scheduled = 0;
    let done = 0;
    for (let day = first; day.slice(0, 7) === first.slice(0, 7) && day <= today; day = addDays(day, 1)) {
      if (!isScheduledOn(habit, day)) continue;
      scheduled++;
      if (doneDays.has(day)) done++;
    }
    const rate = scheduled ? done / scheduled : null;
    return {
      label: MONTH_SHORT[month - 1]!,
      title: `${MONTH_SHORT[month - 1]} ${year} : ${rate === null ? "rien de prévu" : `${Math.round(rate * 100)} %`}`,
      state: rate === null ? "off" : rate >= 2 / 3 ? "done" : rate >= 1 / 3 ? "partial" : "missed",
      rate,
    };
  });
}
