import { z } from "zod";
import { addDays, localDate, weekdayOf, zonedTimeToInstant } from "../lib/time";

/**
 * Horaires des automatisations, toujours à l'heure de Bruxelles (heure d'été
 * comprise) : « toutes les N minutes », « chaque jour à HH:MM », « chaque
 * <jour> à HH:MM ». Fichier pur.
 */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure au format HH:MM");

export const scheduleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("interval"), minutes: z.number().int().min(1).max(10_080) }),
  z.object({ kind: z.literal("daily"), at: time }),
  // 0 = lundi … 6 = dimanche (comme src/lib/time.ts).
  z.object({ kind: z.literal("weekly"), weekday: z.number().int().min(0).max(6), at: time }),
]);
export type Schedule = z.infer<typeof scheduleSchema>;

export const WEEKDAYS_FR = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;

/** Premier passage strictement après `after`. */
export function nextRun(schedule: Schedule, after: Date): Date {
  if (schedule.kind === "interval") return new Date(after.getTime() + schedule.minutes * 60_000);
  const today = localDate(after);
  if (schedule.kind === "daily") {
    const candidate = zonedTimeToInstant(today, schedule.at);
    return candidate > after ? candidate : zonedTimeToInstant(addDays(today, 1), schedule.at);
  }
  const diff = (schedule.weekday - weekdayOf(today) + 7) % 7;
  const candidate = zonedTimeToInstant(addDays(today, diff), schedule.at);
  return candidate > after ? candidate : zonedTimeToInstant(addDays(today, diff + 7), schedule.at);
}

function clock(at: string): string {
  return at.replace(":", " h ");
}

export function describeSchedule(schedule: Schedule): string {
  if (schedule.kind === "interval") {
    if (schedule.minutes % 1440 === 0) return schedule.minutes === 1440 ? "chaque jour" : `tous les ${schedule.minutes / 1440} jours`;
    if (schedule.minutes % 60 === 0) return schedule.minutes === 60 ? "toutes les heures" : `toutes les ${schedule.minutes / 60} heures`;
    return schedule.minutes === 1 ? "chaque minute" : `toutes les ${schedule.minutes} minutes`;
  }
  if (schedule.kind === "daily") return `chaque jour à ${clock(schedule.at)}`;
  return `chaque ${WEEKDAYS_FR[schedule.weekday]} à ${clock(schedule.at)}`;
}
