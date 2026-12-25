import { addDays } from "./time";
import { periodStarts, type SportPeriod } from "./today";

/**
 * « Santé générale » sur Aujourd'hui (plan unique 12) : jusqu'à six mesures en
 * grille 3 × 2 — valeur, unité, petite courbe et évolution sur la semaine, le
 * mois ou l'année. Alex choisit lesquelles (Santé › Mesures) ; sans choix, les
 * six d'origine. Pur : la page lit les mesures (chiffrées) seulement après le
 * contrôle serveur de la reconfirmation, puis calcule ici.
 */
export const HEALTH_TILES = [
  { kind: "vo2max", label: "VO2 max", unit: "ml/kg/min", mode: "last", digits: 1 },
  { kind: "sleep", label: "Sommeil · moyenne", unit: "h", mode: "mean", digits: 2 },
  { kind: "resting_hr", label: "Fréquence au repos", unit: "bpm", mode: "mean", digits: 0 },
  { kind: "hrv", label: "Variabilité cardiaque", unit: "ms", mode: "mean", digits: 0 },
  { kind: "steps", label: "Pas par jour", unit: "pas", mode: "mean", digits: 0 },
  { kind: "weight", label: "Poids", unit: "kg", mode: "last", digits: 1 },
  // Au choix d'Alex (25/12/2026) : la moyenne du jour de la fréquence cardiaque (ADR 0062), l'énergie active, la graisse corporelle.
  { kind: "heart_rate", label: "Fréquence cardiaque · moyenne", unit: "bpm", mode: "mean", digits: 0 },
  { kind: "active_energy", label: "Énergie active par jour", unit: "kcal", mode: "mean", digits: 0 },
  { kind: "body_fat_pct", label: "Graisse corporelle", unit: "%", mode: "last", digits: 1 },
] as const;
export type HealthTileKind = (typeof HEALTH_TILES)[number]["kind"];
export const HEALTH_TILE_KINDS = HEALTH_TILES.map((t) => t.kind) as [HealthTileKind, ...HealthTileKind[]];
/** La grille est en 3 × 2 : six tuiles au plus. */
export const MAX_HEALTH_TILES = 6;
/** Les six tuiles d'origine, montrées tant qu'Alex n'a rien choisi. */
export const DEFAULT_HEALTH_TILES: readonly HealthTileKind[] = ["vo2max", "sleep", "resting_hr", "hrv", "steps", "weight"];

/** Un choix lu en base, remis dans l'ordre de la grille ; une sorte inconnue d'ici est ignorée, un choix vide rend les six d'origine. */
export function normalizeTileKinds(kinds: readonly string[]): HealthTileKind[] {
  const chosen = HEALTH_TILE_KINDS.filter((kind) => kinds.includes(kind)).slice(0, MAX_HEALTH_TILES);
  return chosen.length ? chosen : [...DEFAULT_HEALTH_TILES];
}

export type HealthTile = {
  kind: HealthTileKind;
  label: string;
  unit: string;
  /** Décimales montrées (une pour le poids, la VO2 max et la graisse corporelle). */
  digits: number;
  /** Les périodes, de la plus ancienne à celle en cours ; `null` quand aucune mesure n'y tombe. */
  points: { label: string; value: number | null }[];
  /** La valeur montrée : la période en cours, ou la dernière qui a des mesures. */
  value: number | null;
  /** Le libellé de la période de `value` quand ce n'est pas celle en cours (série incomplète). */
  from: string | null;
  /** L'écart avec la période d'avant ; `null` s'il manque l'une des deux. */
  delta: number | null;
  /** Nombre de périodes sans aucune mesure. */
  gaps: number;
};

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Une mesure par période : la moyenne, ou la dernière valeur (poids, VO2 max : on veut où l'on en est). */
export function healthTile(
  spec: (typeof HEALTH_TILES)[number],
  points: readonly { day: string; value: number }[],
  today: string,
  period: SportPeriod,
): HealthTile {
  const buckets = periodStarts(today, period).map((s) => {
    const inside = points.filter((p) => p.day >= s.key && p.day < s.next && p.day <= today);
    if (!inside.length) return { label: s.label, value: null };
    const raw = spec.mode === "last" ? inside.at(-1)!.value : inside.reduce((n, p) => n + p.value, 0) / inside.length;
    return { label: s.label, value: round(raw, spec.digits) };
  });
  const lastIndex = buckets.findLastIndex((b) => b.value !== null);
  const current = lastIndex >= 0 ? buckets[lastIndex]! : null;
  const before = lastIndex > 0 ? buckets[lastIndex - 1]! : null;
  return {
    kind: spec.kind,
    label: spec.label,
    unit: spec.unit,
    digits: spec.digits,
    points: buckets,
    value: current?.value ?? null,
    from: current && lastIndex !== buckets.length - 1 ? current.label : null,
    delta: current?.value != null && before?.value != null ? round(current.value - before.value, spec.digits) : null,
    gaps: buckets.filter((b) => b.value === null).length,
  };
}

/** Les tuiles choisies pour une période. `series` : les mesures par sorte, déjà déchiffrées (sommeil en heures). */
export function healthTiles(
  series: Partial<Record<HealthTileKind, readonly { day: string; value: number }[]>>,
  today: string,
  period: SportPeriod,
  kinds: readonly HealthTileKind[] = DEFAULT_HEALTH_TILES,
): HealthTile[] {
  return HEALTH_TILES.filter((spec) => kinds.includes(spec.kind)).map((spec) => healthTile(spec, series[spec.kind] ?? [], today, period));
}

/** Le premier jour à lire pour couvrir les trois périodes (cinq années pleines). */
export type SportWeekHealth = {
  stepsYesterday: number | null;
  /** Moyenne des sept jours d'avant hier ; null sous trois jours mesurés (rien de fiable à comparer). */
  stepsUsual: number | null;
  weightKg: number | null;
  idealWeightKg: number | null;
};

/**
 * Les deux chiffres de santé de la ligne « Sport, cette semaine » : les pas d'hier, jugés par rapport
 * à l'habitude d'Alex (il n'a pas d'objectif de pas), et le dernier poids à côté du poids idéal.
 */
export function sportWeekHealth(
  steps: readonly { day: string; value: number }[],
  weight: readonly { day: string; value: number }[],
  today: string,
  idealWeightKg: number | null,
): SportWeekHealth {
  const yesterday = addDays(today, -1);
  const before = steps.filter((p) => p.day < yesterday && p.day >= addDays(yesterday, -7));
  const last = [...weight].sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  return {
    stepsYesterday: steps.find((p) => p.day === yesterday)?.value ?? null,
    stepsUsual: before.length >= 3 ? Math.round(before.reduce((n, p) => n + p.value, 0) / before.length) : null,
    weightKg: last?.value ?? null,
    idealWeightKg,
  };
}

export function healthFrom(today: string): string {
  return `${Number(today.slice(0, 4)) - 4}-01-01`;
}
