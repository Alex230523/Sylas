import { addDays, startOfWeek } from "../../lib/time";
import type { WorkoutFact } from "./progress";

/**
 * Course : meilleurs temps et prévisions par distance (refonte du 30/12/2026). Fonctions pures.
 *
 * SYLAS ne garde d'une sortie que sa distance et sa durée totales (pas d'allure au kilomètre) : un
 * « meilleur temps » est donc celui d'une sortie entière de cette distance, et une prévision part de la
 * meilleure sortie récente, étendue par la formule de Riegel (T2 = T1 × (D2 / D1)^1,06). Elle sous-estime
 * quelqu'un qui ne court jamais à fond : l'écran le dit.
 */
export const RUN_DISTANCES = [
  { id: "5k", label: "5 km", meters: 5000 },
  { id: "10k", label: "10 km", meters: 10000 },
  { id: "semi", label: "Semi-marathon", meters: 21097.5 },
  { id: "marathon", label: "Marathon", meters: 42195 },
] as const;
export type RunDistanceId = (typeof RUN_DISTANCES)[number]["id"];

const RIEGEL = 1.06;
/** Une sortie compte pour une distance entre 97 % (le GPS coupe court) et 110 % de celle-ci. */
const MATCH_MIN = 0.97;
const MATCH_MAX = 1.1;
/** Fenêtre des sorties qui servent de référence à une prévision. */
export const FORECAST_WINDOW_DAYS = 120;
const REFERENCE_MIN_M = 3000;

type Run = WorkoutFact & { durationSeconds: number; distanceM: number };
const isRun = (f: WorkoutFact): f is Run => f.sport === "running" && !!f.durationSeconds && !!f.distanceM && f.distanceM >= 1000;

export const riegel = (seconds: number, fromM: number, toM: number) => seconds * (toM / fromM) ** RIEGEL;

export type BestEffort = {
  id: RunDistanceId;
  label: string;
  /** Temps ramené à la distance exacte, à l'allure de la sortie. */
  seconds: number;
  itemId: string;
  day: string;
};

/** Le meilleur temps par distance : la sortie la plus rapide parmi celles de cette longueur. */
export function bestEfforts(facts: readonly WorkoutFact[]): BestEffort[] {
  const runs = facts.filter(isRun);
  return RUN_DISTANCES.flatMap((d) => {
    let best: BestEffort | null = null;
    for (const r of runs) {
      if (r.distanceM < d.meters * MATCH_MIN || r.distanceM > d.meters * MATCH_MAX) continue;
      const seconds = Math.round((r.durationSeconds / r.distanceM) * d.meters);
      if (!best || seconds < best.seconds) best = { id: d.id, label: d.label, seconds, itemId: r.itemId, day: r.day };
    }
    return best ? [best] : [];
  });
}

export type Forecast = {
  id: RunDistanceId;
  label: string;
  meters: number;
  seconds: number;
  /** Faux quand la distance visée dépasse 2,5 fois la sortie de référence : l'ordre de grandeur seulement. */
  reliable: boolean;
};
export type Forecasts = { reference: { itemId: string; day: string; distanceM: number; durationSeconds: number }; rows: Forecast[] };

/** Prévisions à partir de la meilleure sortie des 120 derniers jours (celle qui promet le meilleur 10 km). */
export function runForecasts(facts: readonly WorkoutFact[], today: string): Forecasts | null {
  const since = addDays(today, -FORECAST_WINDOW_DAYS);
  let reference: Run | null = null;
  let best = Infinity;
  for (const f of facts) {
    if (!isRun(f) || f.day < since || f.day > today || f.distanceM < REFERENCE_MIN_M) continue;
    const tenK = riegel(f.durationSeconds, f.distanceM, 10000);
    if (tenK < best) {
      best = tenK;
      reference = f;
    }
  }
  if (!reference) return null;
  const ref = reference;
  return {
    reference: { itemId: ref.itemId, day: ref.day, distanceM: ref.distanceM, durationSeconds: ref.durationSeconds },
    rows: RUN_DISTANCES.map((d) => ({
      id: d.id,
      label: d.label,
      meters: d.meters,
      seconds: Math.round(riegel(ref.durationSeconds, ref.distanceM, d.meters)),
      reliable: d.meters <= ref.distanceM * 2.5,
    })),
  };
}

export type WeekLoad = { thisWeekKm: number; averageKm: number; ratio: number | null };

/** Charge de la semaine : les kilomètres courus depuis lundi, face à la moyenne des quatre semaines d'avant. */
export function weekLoad(facts: readonly WorkoutFact[], today: string): WeekLoad {
  const monday = startOfWeek(today);
  const km = (from: string, to: string) =>
    facts.filter((f) => isRun(f) && f.day >= from && f.day <= to).reduce((s, f) => s + (f.distanceM ?? 0), 0) / 1000;
  const thisWeekKm = Math.round(km(monday, today) * 10) / 10;
  const averageKm = Math.round((km(addDays(monday, -28), addDays(monday, -1)) / 4) * 10) / 10;
  return { thisWeekKm, averageKm, ratio: averageKm >= 5 ? thisWeekKm / averageKm : null };
}

/** La phrase discrète de charge ; rien quand il n'y a pas assez de recul. */
export function weekLoadSentence(load: WeekLoad): string | null {
  if (load.ratio === null) return null;
  const km = (v: number) => `${v.toLocaleString("fr-BE", { maximumFractionDigits: 1 })} km`;
  const base = `Cette semaine : ${km(load.thisWeekKm)}, pour ${km(load.averageKm)} par semaine en moyenne sur les quatre précédentes.`;
  return load.ratio > 1.3 ? `${base} C'est nettement plus : garde une sortie facile.` : base;
}
