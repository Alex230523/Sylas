import { addDays, localDate, localTime, startOfWeek, weekdayOf, zonedTimeToInstant } from "../../lib/time";

/**
 * Les choix de « Mettre en attente » d'un mail (V7 M6), calculés dans le fuseau des réglages : Ce soir (18 h),
 * Demain (8 h), Ce week-end (samedi 9 h), Semaine prochaine (lundi 8 h). Un choix déjà passé n'est pas proposé ;
 * l'instant exact est toujours montré avant de valider. Pur : la page et les tests passent l'heure.
 */
export type SnoozeChoice = { id: "soir" | "demain" | "week-end" | "semaine"; label: string; at: Date };

export function snoozeChoices(now: Date): SnoozeChoice[] {
  const today = localDate(now);
  const weekday = weekdayOf(today);
  const saturday = weekday < 5 ? addDays(today, 5 - weekday) : addDays(today, 7 - weekday + 5);
  const choices: SnoozeChoice[] = [
    { id: "soir", label: "Ce soir", at: zonedTimeToInstant(today, "18:00") },
    { id: "demain", label: "Demain", at: zonedTimeToInstant(addDays(today, 1), "08:00") },
    // Le week-end en cours ne se propose pas : « Ce week-end » vise le prochain samedi.
    { id: "week-end", label: "Ce week-end", at: zonedTimeToInstant(saturday, "09:00") },
    { id: "semaine", label: "Semaine prochaine", at: zonedTimeToInstant(addDays(startOfWeek(today), 7), "08:00") },
  ];
  return choices.filter((c) => c.at.getTime() > now.getTime() + 60_000);
}

const dayLabel = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Brussels" });

/** « samedi 26 décembre à 09:00 » : l'instant exact, dans le fuseau des réglages. */
export function snoozeLabel(at: Date): string {
  return `${dayLabel.format(at)} à ${localTime(at)}`;
}
