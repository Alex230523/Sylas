import { addDays, weekdayOf, zonedTimeToInstant } from "../../lib/time";

/**
 * Créneaux libres de l'agenda (automatisations « Semaine planifiée » et
 * « Tâche → créneau »). Fichier pur : on lui donne les occupations, il rend
 * les trous dans les heures de travail, puis place des tâches dedans.
 *
 * Règles volontairement simples et prévisibles :
 * - heures de travail par défaut : du lundi au vendredi, 9 h – 12 h et
 *   13 h 30 – 18 h (heure de Bruxelles) ;
 * - un événement « journée entière » ne bloque pas (anniversaire, rappel) ;
 * - un créneau commence à un quart d'heure rond ; 15 minutes de marge entre
 *   deux tâches placées ; jamais dans le passé.
 */
export type Interval = { start: Date; end: Date };

export type WorkHours = {
  /** Jours travaillés : 0 = lundi … 6 = dimanche. */
  days: number[];
  ranges: { from: string; to: string }[];
};

export const DEFAULT_WORK_HOURS: WorkHours = {
  days: [0, 1, 2, 3, 4],
  ranges: [
    { from: "09:00", to: "12:00" },
    { from: "13:30", to: "18:00" },
  ],
};

const QUARTER = 15 * 60_000;

function roundUpToQuarter(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / QUARTER) * QUARTER);
}

/** Fusionne des intervalles qui se chevauchent ou se touchent, triés par début. */
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Interval[] = [];
  for (const current of sorted) {
    const last = merged.at(-1);
    if (last && current.start <= last.end) {
      if (current.end > last.end) last.end = current.end;
    } else {
      merged.push({ start: current.start, end: current.end });
    }
  }
  return merged;
}

/**
 * Trous d'au moins `minMinutes` minutes, du jour `from` pendant `days` jours,
 * dans les heures de travail, hors occupations et hors passé.
 */
export function freeSlots(options: {
  busy: Interval[];
  from: string;
  days: number;
  now: Date;
  minMinutes: number;
  hours?: WorkHours;
}): Interval[] {
  const hours = options.hours ?? DEFAULT_WORK_HOURS;
  const busy = mergeIntervals(options.busy);
  const free: Interval[] = [];
  for (let offset = 0; offset < options.days; offset++) {
    const day = addDays(options.from, offset);
    if (!hours.days.includes(weekdayOf(day))) continue;
    for (const range of hours.ranges) {
      let start = zonedTimeToInstant(day, range.from);
      const end = zonedTimeToInstant(day, range.to);
      if (start < options.now) start = options.now;
      start = roundUpToQuarter(start);
      for (const b of busy) {
        if (b.end <= start || b.start >= end) continue;
        if (b.start > start) free.push({ start, end: b.start });
        if (b.end > start) start = roundUpToQuarter(b.end);
      }
      if (end > start) free.push({ start, end });
    }
  }
  return free.filter((slot) => slot.end.getTime() - slot.start.getTime() >= options.minMinutes * 60_000);
}

export type Placement = { taskId: string; start: Date; end: Date };

/**
 * Place les tâches (dans l'ordre donné : la plus urgente d'abord) dans le
 * premier trou assez long. Une tâche qui ne trouve pas de place est laissée
 * de côté ; au plus `maxPerDay` tâches le même jour.
 */
export function placeTasks(
  tasks: { id: string; minutes: number }[],
  slots: Interval[],
  options: { bufferMinutes?: number; maxPerDay?: number; dayOf?: (date: Date) => string } = {},
): Placement[] {
  const buffer = (options.bufferMinutes ?? 15) * 60_000;
  const remaining = slots.map((s) => ({ start: s.start, end: s.end }));
  const perDay = new Map<string, number>();
  const placements: Placement[] = [];
  for (const task of tasks) {
    const length = task.minutes * 60_000;
    for (const slot of remaining) {
      const day = options.dayOf?.(slot.start) ?? slot.start.toISOString().slice(0, 10);
      if (options.maxPerDay && (perDay.get(day) ?? 0) >= options.maxPerDay) continue;
      if (slot.end.getTime() - slot.start.getTime() < length) continue;
      const start = slot.start;
      const end = new Date(start.getTime() + length);
      placements.push({ taskId: task.id, start, end });
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
      slot.start = roundUpToQuarter(new Date(end.getTime() + buffer));
      break;
    }
  }
  return placements;
}
