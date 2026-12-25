import { addDays } from "../../lib/time";

/**
 * Séances et récupération (ADR 0064) : pour une mesure du jour (la nuit qui se
 * termine ce jour-là, la VFC, le pouls au repos), les jours qui suivent un jour
 * avec séance face aux autres. Fonctions pures : l'appelant, dans la zone
 * santé, a déjà déchiffré les mesures et lu les jours de séance.
 *
 * Ce module DÉCRIT deux moyennes. Il ne dit pas qu'une séance en est la cause,
 * ne pose aucun seuil et ne conseille rien.
 */
export const MIN_DAYS_PER_GROUP = 5;

export type DayGroup = { days: number; mean: number };
export type AfterSessionSplit = { afterSession: DayGroup; otherDays: DayGroup };

/**
 * Coupe les jours mesurés entre `from` et `to` selon que la VEILLE portait une
 * séance faite. `null` s'il n'y a pas 5 jours mesurés de chaque côté.
 */
export function afterSessionSplit(
  points: readonly { day: string; value: number }[],
  sessionDays: ReadonlySet<string>,
  from: string,
  to: string,
): AfterSessionSplit | null {
  const after: number[] = [];
  const other: number[] = [];
  for (const p of points) {
    if (p.day < from || p.day > to || !Number.isFinite(p.value)) continue;
    (sessionDays.has(addDays(p.day, -1)) ? after : other).push(p.value);
  }
  if (after.length < MIN_DAYS_PER_GROUP || other.length < MIN_DAYS_PER_GROUP) return null;
  const group = (values: number[]): DayGroup => ({ days: values.length, mean: values.reduce((a, b) => a + b, 0) / values.length });
  return { afterSession: group(after), otherDays: group(other) };
}
