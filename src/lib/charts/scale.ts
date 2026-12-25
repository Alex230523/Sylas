import { addDays } from "../time";

/**
 * Calculs des petits graphiques (évolution des mesures, ADR 0042) : bornes,
 * graduations « rondes », et découpe d'une courbe là où des jours manquent.
 * Purs, sans dessin : le composant les met en SVG.
 */

/** Bornes d'un axe vertical, avec un peu d'air ; une série plate reçoit une marge. */
export function valueDomain(values: readonly number[], options: { zero?: boolean } = {}): [number, number] {
  if (!values.length) return [0, 1];
  let min = Math.min(...values);
  const max = Math.max(...values);
  if (options.zero) min = Math.min(0, min);
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    return [min - pad, max + pad];
  }
  const pad = (max - min) * 0.1;
  return [options.zero && min >= 0 ? 0 : min - pad, max + pad];
}

/** Graduations « rondes » (1, 2, 2,5 ou 5 × 10^n) entre deux bornes, au plus `count` environ. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  // Le pas rond le plus proche du pas idéal (en rapport) : ni trois traits perdus, ni une échelle serrée.
  const step = [1, 2, 2.5, 5, 10]
    .map((m) => m * power)
    .reduce((best, s) => (Math.abs(Math.log(s / raw)) < Math.abs(Math.log(best / raw)) ? s : best));
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

/** Position linéaire de `v` dans [r0, r1] pour un domaine [d0, d1]. */
export function scale(v: number, [d0, d1]: readonly [number, number], [r0, r1]: readonly [number, number]): number {
  return d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/** Les jours de `from` à `to` compris (AAAA-MM-JJ). */
export function dayRange(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to && days.length < 4000; d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * Découpe une suite de mesures en morceaux de courbe : au-delà de `maxGap`
 * jours sans mesure, on lève le crayon (on n'invente pas la semaine où la
 * montre est restée sur la table).
 */
export function segments<T extends { day: string }>(points: readonly T[], maxGap = 3): T[][] {
  const sorted = [...points].sort((a, b) => a.day.localeCompare(b.day));
  const out: T[][] = [];
  for (const p of sorted) {
    const last = out.at(-1)?.at(-1);
    if (last && addDays(last.day, maxGap) >= p.day) out.at(-1)!.push(p);
    else out.push([p]);
  }
  return out;
}

/** Moyenne, plus bas, plus haut : la phrase qui résume un graphique pour un lecteur d'écran. */
export function summary(values: readonly number[]): { min: number; max: number; mean: number } | null {
  if (!values.length) return null;
  return { min: Math.min(...values), max: Math.max(...values), mean: values.reduce((a, b) => a + b, 0) / values.length };
}

/**
 * Moyenne glissante : pour chaque jour mesuré, la moyenne des valeurs des
 * `window` derniers jours de calendrier (ce jour compris). Un jour dont la
 * fenêtre compte moins de `min` mesures n'a pas de point : la tendance ne
 * s'invente pas sur deux valeurs.
 */
export function rollingMean(
  points: readonly { day: string; value: number }[],
  options: { window?: number; min?: number } = {},
): { day: string; value: number }[] {
  const window = options.window ?? 7;
  const min = options.min ?? 4;
  const sorted = [...points].sort((a, b) => a.day.localeCompare(b.day));
  const at = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
  const out: { day: string; value: number }[] = [];
  let start = 0;
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i]!.value;
    while (at(sorted[i]!.day) - at(sorted[start]!.day) >= window) sum -= sorted[start++]!.value;
    const count = i - start + 1;
    if (count >= min) out.push({ day: sorted[i]!.day, value: sum / count });
  }
  return out;
}
