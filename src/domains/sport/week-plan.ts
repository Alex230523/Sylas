import { addDays, daysBetween } from "../../lib/time";
import { dayLabel } from "./coach";
import type { PlanSection } from "./running";
import type { ReadinessLevel } from "./readiness";

/**
 * Plan de la semaine (refonte du 30/12/2026, lot 4) : la semaine jour par jour — ce qui est fait, à
 * confirmer, prévu ou manqué — ses chiffres, et des conseils tirés de ce qui a été fait. Fonctions pures.
 *
 * Les conseils sont des règles écrites ici, calculées dans SYLAS, sans IA. Ils proposent de DÉCALER une
 * séance plutôt que de l'alléger (demande d'Alex) ; rien ne bouge sans son clic.
 */
export type WeekEntryState = "done" | "pending" | "planned" | "missed";

export type WeekEntry = {
  id: string;
  state: WeekEntryState;
  section: PlanSection;
  name: string;
  /** Jour local (AAAA-MM-JJ) et heure locale (HH:MM). */
  day: string;
  time: string;
  minutes: number | null;
  /** Séance dure : salle, ou course en fractionné, tempo ou sortie longue. */
  hard: boolean;
};

export type WeekDay = { day: string; entries: WeekEntry[]; sections: PlanSection[]; rest: boolean; today: boolean; past: boolean };

export type WeekStats = {
  total: number;
  done: number;
  pending: number;
  missed: number;
  bySection: { section: PlanSection; count: number }[];
  plannedMinutes: number;
  doneMinutes: number;
  restDays: string[];
};

export type WeekView = { weekStart: string; days: WeekDay[]; stats: WeekStats };

const byTime = (a: WeekEntry, b: WeekEntry) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time);

/** Les sept jours d'une semaine (lundi d'abord) avec leurs séances, et les chiffres de la semaine. */
export function buildWeek(weekStart: string, entries: readonly WeekEntry[], today: string): WeekView {
  const weekEnd = addDays(weekStart, 6);
  const inWeek = entries.filter((e) => e.day >= weekStart && e.day <= weekEnd).sort(byTime);
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(weekStart, i);
    const list = inWeek.filter((e) => e.day === day);
    // Une séance manquée ne remplit pas le jour : il a été, de fait, un jour sans sport.
    const held = list.filter((e) => e.state !== "missed");
    return {
      day,
      entries: list,
      sections: [...new Set(held.map((e) => e.section))],
      rest: held.length === 0,
      today: day === today,
      past: day < today,
    };
  });
  const sections = new Map<PlanSection, number>();
  for (const e of inWeek) sections.set(e.section, (sections.get(e.section) ?? 0) + 1);
  const minutes = (list: WeekEntry[]) => list.reduce((s, e) => s + (e.minutes ?? 0), 0);
  return {
    weekStart,
    days,
    stats: {
      total: inWeek.length,
      done: inWeek.filter((e) => e.state === "done").length,
      pending: inWeek.filter((e) => e.state === "pending").length,
      missed: inWeek.filter((e) => e.state === "missed").length,
      bySection: [...sections].map(([section, count]) => ({ section, count })),
      plannedMinutes: minutes(inWeek.filter((e) => e.state !== "missed")),
      doneMinutes: minutes(inWeek.filter((e) => e.state === "done")),
      restDays: days.filter((d) => d.rest).map((d) => d.day),
    },
  };
}

export type AdviceKind = "missed" | "low_readiness" | "hard_runs" | "no_rest" | "streak";

export type WeekAdvice = {
  kind: AdviceKind;
  /** La séance concernée, quand le conseil propose de la décaler. */
  entry: WeekEntry | null;
  /** Jours qui expliquent le conseil (la série de jours, la veille…). */
  days: string[];
  /** Jour libre proposé ; null quand il n'y en a pas dans les sept jours. */
  shiftTo: string | null;
};

/** Jours de suite sans repos à partir desquels SYLAS le signale. */
export const STREAK_DAYS = 4;
const MAX_ADVICE = 3;

/**
 * Conseils de la semaine, d'après ce qui a été fait et ce qui reste prévu. `entries` couvre au moins de
 * six jours avant `today` à sept jours après. Un jour « libre » n'a aucune séance (faite ou prévue).
 */
export function weekAdvice(input: { entries: readonly WeekEntry[]; today: string; readiness: ReadinessLevel | null }): WeekAdvice[] {
  const { today, readiness } = input;
  const entries = [...input.entries].sort(byTime);
  const busy = new Set(entries.filter((e) => e.state !== "missed").map((e) => e.day));
  const taken = new Set<string>();
  const freeAfter = (from: string): string | null => {
    for (let i = 1; i <= 7; i++) {
      const day = addDays(from, i);
      if (day > today && !busy.has(day) && !taken.has(day)) return day;
    }
    return null;
  };
  const out: WeekAdvice[] = [];
  const seen = new Set<string>();
  const push = (advice: WeekAdvice) => {
    if (out.length >= MAX_ADVICE) return;
    if (advice.entry) {
      if (seen.has(advice.entry.id)) return;
      seen.add(advice.entry.id);
    }
    if (advice.shiftTo) taken.add(advice.shiftTo);
    out.push(advice);
  };

  // 1. Une séance prévue qui n'a pas eu lieu (sept derniers jours) : la reprendre un jour libre.
  for (const e of entries)
    if (e.state === "missed" && daysBetween(e.day, today) <= 6)
      push({ kind: "missed", entry: e, days: [e.day], shiftTo: freeAfter(today) });

  // 2. Forme basse ce matin et séance dure prévue aujourd'hui : décaler, ou alléger (les deux, choix d'Alex du 31/12).
  if (readiness === "low")
    for (const e of entries)
      if (e.state === "planned" && e.day === today && e.hard)
        push({ kind: "low_readiness", entry: e, days: [today], shiftTo: freeAfter(today) });

  // 3. Deux courses dures deux jours de suite : décaler la seconde.
  const hardRun = (day: string) => entries.some((e) => e.day === day && e.section === "course" && e.hard && e.state !== "missed");
  for (const e of entries)
    if (e.state === "planned" && e.day >= today && e.section === "course" && e.hard && hardRun(addDays(e.day, -1)))
      push({ kind: "hard_runs", entry: e, days: [addDays(e.day, -1), e.day], shiftTo: freeAfter(e.day) });

  // 4. Quatre jours de suite (ou plus) avec une séance, dont au moins une encore à venir : poser un repos.
  let streak: string[] = [];
  const flush = () => {
    if (streak.length >= STREAK_DAYS) {
      const upcoming = entries.filter((e) => e.state === "planned" && streak.includes(e.day) && e.day >= today);
      const target = [...upcoming].reverse().find((e) => e.hard) ?? upcoming[upcoming.length - 1];
      if (target) push({ kind: "streak", entry: target, days: [...streak], shiftTo: freeAfter(streak[streak.length - 1]!) });
    }
    streak = [];
  };
  for (let i = -6; i <= 7; i++) {
    const day = addDays(today, i);
    if (busy.has(day)) streak.push(day);
    else flush();
  }
  flush();
  return out;
}

/** Deux sections le même jour : le jour porte les deux couleurs, moitié-moitié. Au-delà de deux, les deux premières. */
export function dayColors(sections: readonly PlanSection[]): [PlanSection] | [PlanSection, PlanSection] | [] {
  if (sections.length === 0) return [];
  return sections.length === 1 ? [sections[0]!] : [sections[0]!, sections[1]!];
}

/** Le conseil en deux phrases : ce que SYLAS a vu, et pourquoi. Aucune ne juge, aucune n'est un avis médical. */
export function adviceText(a: WeekAdvice): { title: string; reason: string } {
  const name = a.entry ? `« ${a.entry.name} »` : "la séance";
  switch (a.kind) {
    case "missed":
      return {
        title: `${name} de ${dayLabel(a.days[0]!)} n'a pas été faite.`,
        reason: a.shiftTo
          ? "Tu peux la reprendre un jour libre, ou l'annuler depuis sa fiche."
          : "Aucun jour libre dans les sept jours : annule-la depuis sa fiche, ou garde ta semaine telle quelle.",
      };
    case "low_readiness":
      return {
        title: `Forme basse ce matin : décale ${name}, ou fais sa version allégée.`,
        reason: "Ta forme du jour est basse (sommeil, variabilité cardiaque ou pouls au repos).",
      };
    case "hard_runs":
      return {
        title: "Deux courses dures deux jours de suite.",
        reason: `${name} suit une séance dure de la veille : un jour d'écart laisse récupérer.`,
      };
    case "streak":
      return {
        title: `${a.days.length} jours de suite avec une séance, sans repos.`,
        reason: `Du ${dayLabel(a.days[0]!)} au ${dayLabel(a.days[a.days.length - 1]!)}. Décaler ${name} pose un jour de repos.`,
      };
    default:
      return { title: "Aucun jour de repos cette semaine.", reason: "" };
  }
}

export const ENTRY_STATE_LABELS: Record<WeekEntryState, string> = {
  done: "faite",
  pending: "à confirmer",
  planned: "prévue",
  missed: "manquée",
};
