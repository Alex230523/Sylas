import { addDays, localDate, startOfWeek, zonedParts } from "./time";

/**
 * Calculs purs de la page « Aujourd'hui » (lot 14B) : le moment de la journée,
 * la prochaine chose, la semaine (conflits, journées chargées, échéances), les
 * bulles des projets et le « il y a un an ». Sans base ni React : la page les
 * appelle avec ce qu'elle a déjà lu, et les composants clients peuvent les importer.
 */

export const MOMENTS = ["matin", "journee", "soir"] as const;
export type Moment = (typeof MOMENTS)[number];

export const MOMENT_LABELS: Record<Moment, string> = { matin: "Matin", journee: "Journée", soir: "Soir" };

/** Le moment à Bruxelles : le matin jusqu'à midi, le soir à partir de 18 h. */
export function momentOf(date: Date): Moment {
  const hour = zonedParts(date).hour;
  if (hour < 12) return "matin";
  if (hour < 18) return "journee";
  return "soir";
}

/** Ce qui peut occuper le bandeau « Prochaine chose » : un rendez-vous ou une tâche à heure fixe. */
export type UpcomingItem = {
  id: string;
  title: string;
  start: string;
  end: string;
  kind: "event" | "task";
  href: string;
  /** Lieu d'un rendez-vous : le bandeau propose alors l'itinéraire. */
  location?: string | null;
};

/** Le salut du bloc du moment : le matin dit bonjour, le soir bonsoir, quelle que soit l'heure d'affichage. */
export function momentGreeting(moment: Moment): string {
  return moment === "soir" ? "Bonsoir" : "Bonjour";
}

/** Lien d'itinéraire (Plans d'Apple : l'iPhone et le Mac l'ouvrent directement). */
export function directionsUrl(location: string): string {
  return `https://maps.apple.com/?daddr=${encodeURIComponent(location.trim())}`;
}

/** La chose en cours, sinon la prochaine de la journée ; rien quand la journée est finie. */
export function nextUp(items: UpcomingItem[], now: Date): { item: UpcomingItem; ongoing: boolean } | null {
  const t = now.getTime();
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start));
  const ongoing = sorted.find((i) => Date.parse(i.start) <= t && t < Date.parse(i.end));
  if (ongoing) return { item: ongoing, ongoing: true };
  const next = sorted.find((i) => Date.parse(i.start) > t);
  return next ? { item: next, ongoing: false } : null;
}

/** « dans 25 min », « dans 2 h 10 », « encore 40 min » : un compte à rebours lisible d'un coup d'œil. */
export function describeCountdown(target: Date, now: Date, ongoing: boolean): string {
  const minutes = Math.max(0, Math.round((target.getTime() - now.getTime()) / 60_000));
  const text =
    minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")}` : ""}`;
  if (ongoing) return `encore ${text}`;
  return minutes === 0 ? "maintenant" : `dans ${text}`;
}

export type WeekEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  cancelled?: boolean;
  contextId: string | null;
  contextColor: string | null;
};

export type WeekDeadline = { id: string; title: string; dueOn: string; contextId: string | null; contextColor: string | null };

export type WeekDay = {
  day: string;
  events: WeekEvent[];
  deadlines: WeekDeadline[];
  /** Paires de rendez-vous qui se chevauchent ce jour-là (titres). */
  conflicts: [string, string][];
  busyMinutes: number;
  loaded: boolean;
};

/** Au-delà de six heures de rendez-vous, ou de cinq rendez-vous, la journée est chargée. */
export const LOADED_MINUTES = 6 * 60;
export const LOADED_EVENTS = 5;

/** Rendez-vous à heure fixe qui se chevauchent (un rendez-vous annulé ne gêne personne). */
export function findConflicts(events: WeekEvent[]): [WeekEvent, WeekEvent][] {
  const timed = events.filter((e) => !e.allDay && !e.cancelled).sort((a, b) => a.start.getTime() - b.start.getTime());
  const pairs: [WeekEvent, WeekEvent][] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j]!.start.getTime() >= timed[i]!.end.getTime()) break;
      pairs.push([timed[i]!, timed[j]!]);
    }
  }
  return pairs;
}

/** Les sept jours à partir de `monday`, avec leurs rendez-vous, échéances, conflits et charge. */
export function weekOverview(monday: string, events: WeekEvent[], deadlines: WeekDeadline[]): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((day) => {
    const dayEvents = events
      .filter((e) => (e.allDay ? localDate(e.start) <= day && day < localDate(e.end) : localDate(e.start) === day))
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
    const timed = dayEvents.filter((e) => !e.allDay && !e.cancelled);
    const busyMinutes = Math.round(timed.reduce((n, e) => n + (e.end.getTime() - e.start.getTime()) / 60_000, 0));
    return {
      day,
      events: dayEvents,
      deadlines: deadlines.filter((d) => d.dueOn === day),
      conflicts: findConflicts(dayEvents).map(([a, b]) => [a.title, b.title] as [string, string]),
      busyMinutes,
      loaded: busyMinutes >= LOADED_MINUTES || timed.length >= LOADED_EVENTS,
    };
  });
}

export type BubbleTask = { contextId: string | null; status: string; dueOn: string | null; plannedOn: string | null };
export type BubbleEvent = { contextId: string | null; start: Date; cancelled?: boolean };

/**
 * Les bulles d'un projet, comme Alex les a définies : rouge = à faire aujourd'hui
 * (ou en retard), jaune = à faire mais pas urgent, bleu = rendez-vous du projet
 * d'ici la fin de la semaine, vert = rien en rouge ni en jaune.
 */
export type Bubbles = { red: number; yellow: number; blue: number; ok: boolean };

const OPEN = new Set(["todo", "in_progress"]);

export function projectBubbles(
  contextId: string,
  tasks: BubbleTask[],
  events: BubbleEvent[],
  today: string,
  now: Date,
  weekEnd: string,
): Bubbles {
  let red = 0;
  let yellow = 0;
  for (const t of tasks) {
    if (t.contextId !== contextId || !OPEN.has(t.status)) continue;
    const day = [t.dueOn, t.plannedOn].filter((d): d is string => Boolean(d)).sort()[0];
    if (day && day <= today) red++;
    else yellow++;
  }
  const blue = events.filter(
    (e) => e.contextId === contextId && !e.cancelled && e.start.getTime() >= now.getTime() && localDate(e.start) <= weekEnd,
  ).length;
  return { red, yellow, blue, ok: red === 0 && yellow === 0 };
}

/** Ce qui s'est passé il y a un an, à trois jours près (un trophée, un souvenir daté). */
export function yearAgo<T extends { on: string }>(entries: T[], today: string, windowDays = 3): T[] {
  const [y, m, d] = today.split("-");
  // Le 29 février n'existe pas tous les ans : on retombe sur le 28.
  const anniversary = m === "02" && d === "29" ? `${Number(y) - 1}-02-28` : `${Number(y) - 1}-${m}-${d}`;
  const from = addDays(anniversary, -windowDays);
  const to = addDays(anniversary, windowDays);
  return entries.filter((e) => e.on >= from && e.on <= to);
}

/**
 * Une proposition pour le premier conflit à venir de la semaine (maquette du
 * 15 décembre, « SYLAS propose ») : le jour du conflit, les deux rendez-vous,
 * et le jour le moins chargé d'ici dimanche pour y déplacer le second. Un
 * conflit dont le second rendez-vous a déjà commencé ne se règle plus : il
 * est ignoré. SYLAS ne déplace rien lui-même : Alex décide depuis l'agenda.
 */
export type ConflictSuggestion = { day: string; first: string; second: string; freeDay: string | null };

export function conflictSuggestion(week: WeekDay[], today: string, now: Date): ConflictSuggestion | null {
  let found: { day: string; pair: [WeekEvent, WeekEvent] } | null = null;
  for (const d of week) {
    if (d.day < today) continue;
    const pair = findConflicts(d.events).find(([, b]) => b.start.getTime() > now.getTime());
    if (pair) {
      found = { day: d.day, pair };
      break;
    }
  }
  if (!found) return null;
  const day = found.day;
  const [first, second] = [found.pair[0].title, found.pair[1].title];
  const candidates = week.filter((d) => d.day > today && d.day !== day && !d.loaded && d.conflicts.length === 0);
  const freeDay = candidates.sort((a, b) => a.busyMinutes - b.busyMinutes || a.day.localeCompare(b.day))[0]?.day ?? null;
  return { day, first, second, freeDay };
}

/** Séances faites par semaine, les `weeks` dernières (la plus ancienne d'abord), pour le petit graphe du sport. */
export function workoutsPerWeek(days: readonly string[], today: string, weeks = 8): { monday: string; count: number }[] {
  const thisMonday = startOfWeek(today);
  const mondays = Array.from({ length: weeks }, (_, i) => addDays(thisMonday, (i - weeks + 1) * 7));
  return mondays.map((monday) => ({ monday, count: days.filter((d) => d >= monday && d < addDays(monday, 7)).length }));
}
