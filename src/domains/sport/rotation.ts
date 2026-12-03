import { addDays, weekdayOf } from "../../lib/time";

/**
 * Rotation des séances de salle (A → B → C → D → A…), fonctions pures.
 *
 * La rotation n'est pas une date fixe : la séance suivante est celle qui suit
 * la dernière séance FAITE (une séance sautée ne fait pas avancer la
 * rotation). Les jours d'entraînement, s'il y en a, disent seulement QUAND
 * elle est prévue.
 */
export type RoutineRef = { id: string; name: string; position: number };

/** Routines actives dans l'ordre de la rotation. */
export function orderRoutines<T extends RoutineRef>(routines: readonly T[]): T[] {
  return [...routines].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "fr"));
}

/** Séance qui suit la dernière faite (la première si aucune, ou si la dernière a été retirée de la rotation). */
export function nextRoutine<T extends RoutineRef>(routines: readonly T[], lastDoneId: string | null): T | null {
  const ordered = orderRoutines(routines);
  if (!ordered.length) return null;
  const index = lastDoneId ? ordered.findIndex((r) => r.id === lastDoneId) : -1;
  return ordered[(index + 1) % ordered.length] ?? null;
}

/** 1 = lundi … 7 = dimanche (format de `sport_settings.training_weekdays`). */
export function isoWeekday(day: string): number {
  return weekdayOf(day) + 1;
}

/** Prochain jour d'entraînement à partir d'aujourd'hui inclus ; null sans jour fixe. */
export function nextTrainingDay(today: string, weekdays: readonly number[]): string | null {
  if (!weekdays.length) return null;
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    if (weekdays.includes(isoWeekday(day))) return day;
  }
  return null;
}

export type TodayPlan<T extends RoutineRef> =
  | { kind: "none" }
  | { kind: "done"; routine: T | null }
  | { kind: "planned"; routine: T }
  | { kind: "rest"; routine: T; nextDay: string }
  | { kind: "next"; routine: T };

/**
 * Ce que le cockpit annonce aujourd'hui :
 * - « done » : une séance de la rotation est déjà faite aujourd'hui ;
 * - « planned » : aujourd'hui est un jour d'entraînement, voici la séance ;
 * - « rest » : jour de repos, la prochaine séance et son jour ;
 * - « next » : pas de jour fixe, seulement la prochaine séance ;
 * - « none » : pas de rotation.
 */
export function todayPlan<T extends RoutineRef>(input: {
  today: string;
  routines: readonly T[];
  trainingWeekdays: readonly number[];
  lastDoneRoutineId: string | null;
  doneTodayRoutineId: string | null | undefined;
}): TodayPlan<T> {
  if (input.doneTodayRoutineId !== undefined) {
    return { kind: "done", routine: input.routines.find((r) => r.id === input.doneTodayRoutineId) ?? null };
  }
  const routine = nextRoutine(input.routines, input.lastDoneRoutineId);
  if (!routine) return { kind: "none" };
  if (!input.trainingWeekdays.length) return { kind: "next", routine };
  if (input.trainingWeekdays.includes(isoWeekday(input.today))) return { kind: "planned", routine };
  return { kind: "rest", routine, nextDay: nextTrainingDay(addDays(input.today, 1), input.trainingWeekdays)! };
}
