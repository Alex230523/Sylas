import type { Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { haversine, type TrackPoint } from "./tracks";
import type { WorkoutDetail } from "./splits";
import { readTrack } from "./treks";
import { observedMaxHr, readDetail } from "./workout-detail";
import { getWorkout, type Workout } from "./workouts";

/**
 * Fiche d'une séance en fenêtre (refonte du 30/12/2026) : tout ce que SYLAS sait d'une sortie sur un seul
 * écran — tracé, chiffres, profil, notes — et la comparaison avec la sortie précédente du même genre.
 *
 * Une trace gardée n'a que des positions et des altitudes, pas d'heures : l'allure au kilomètre et les zones
 * cardiaques viennent du détail calculé à l'import (`workout-detail.ts`), quand la séance en a un.
 */

export type ProfilePoint = { km: number; ele: number };

/** Profil d'altitude : `samples` points au plus, à distance régulière le long de la trace. Rien sans altitude. */
export function elevationProfile(points: readonly TrackPoint[], samples = 80): ProfilePoint[] | null {
  const withEle = points.filter((p): p is TrackPoint & { ele: number } => p.ele !== null);
  if (withEle.length < 2) return null;
  let distance = 0;
  const along = withEle.map((p, i) => {
    if (i > 0) distance += haversine(withEle[i - 1]!, p);
    return { km: distance / 1000, ele: p.ele };
  });
  if (distance < 100) return null;
  if (along.length <= samples) return along;
  const step = along.length / samples;
  const out = Array.from({ length: samples }, (_, i) => along[Math.floor(i * step)]!);
  out[out.length - 1] = along[along.length - 1]!;
  return out;
}

export type Comparable = Pick<Workout, "id" | "title" | "startedAt" | "durationSeconds" | "distanceM" | "avgHr" | "elevationGainM">;

/** Secondes au kilomètre, ou null quand la distance ou la durée manque. */
export function paceSecondsPerKm(durationSeconds: number | null, distanceM: number | null): number | null {
  if (!durationSeconds || !distanceM || distanceM < 200) return null;
  return durationSeconds / (distanceM / 1000);
}

export type Comparison = {
  previous: Comparable;
  /** Négatif : plus vite que la fois d'avant. */
  paceDeltaSeconds: number | null;
  hrDelta: number | null;
  distanceDeltaM: number | null;
};

export function compareWorkouts(current: Comparable, previous: Comparable): Comparison {
  const now = paceSecondsPerKm(current.durationSeconds, current.distanceM);
  const before = paceSecondsPerKm(previous.durationSeconds, previous.distanceM);
  return {
    previous,
    paceDeltaSeconds: now !== null && before !== null ? Math.round(now - before) : null,
    hrDelta: current.avgHr !== null && previous.avgHr !== null ? current.avgHr - previous.avgHr : null,
    distanceDeltaM: current.distanceM !== null && previous.distanceM !== null ? Math.round(current.distanceM - previous.distanceM) : null,
  };
}

/** La phrase qui résume une comparaison, sans jugement médical : plus vite, plus lent, pareil. */
export function comparisonSentence(c: Comparison): string | null {
  const parts: string[] = [];
  if (c.paceDeltaSeconds !== null) {
    const s = Math.abs(c.paceDeltaSeconds);
    parts.push(s < 3 ? "même allure" : `${s} s ${c.paceDeltaSeconds < 0 ? "de moins" : "de plus"} au kilomètre`);
  }
  if (c.hrDelta !== null) {
    const d = Math.abs(c.hrDelta);
    parts.push(d < 2 ? "même fréquence cardiaque" : `${d} battements ${c.hrDelta < 0 ? "de moins" : "de plus"} par minute`);
  }
  return parts.length ? `${parts.join(", ")}.` : null;
}

/**
 * La séance précédente du même genre : même modèle de sortie si la séance en a un, sinon même sport et
 * distance à 20 % près ; pour un sport sans distance, la précédente du même sport.
 */
export async function previousComparable(db: Queryable, workout: Workout): Promise<Comparable | null> {
  const row = (
    await db.query<{ item_id: string }>(
      `SELECT w.item_id FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE i.archived_at IS NULL AND w.status = 'done' AND w.sport = $2 AND w.started_at < $3 AND w.item_id <> $1
          AND ($4::uuid IS NULL OR w.run_template_id = $4)
          AND ($4::uuid IS NOT NULL OR $5::numeric IS NULL OR w.distance_m BETWEEN $5::numeric * 0.8 AND $5::numeric * 1.2)
        ORDER BY w.started_at DESC LIMIT 1`,
      [workout.id, workout.sport, workout.startedAt, workout.runTemplateId, workout.distanceM],
    )
  ).rows[0];
  return row ? await getWorkout(db, row.item_id) : null;
}

export type WorkoutSheetData = {
  workout: Workout;
  /** [longitude, latitude] : le tracé pour la carte ; null sans trace. */
  coordinates: [number, number][] | null;
  profile: ProfilePoint[] | null;
  comparison: Comparison | null;
  /** Allure au kilomètre et cardio gardés à l'import (31/12/2026) ; null pour une séance importée avant, ou sans heures. */
  detail: WorkoutDetail | null;
  /** Fréquence maximale observée sur douze mois : la référence des zones. */
  maxHr: number | null;
};

export async function loadWorkoutSheet(db: Queryable, keyring: Keyring, id: string): Promise<WorkoutSheetData | null> {
  const workout = await getWorkout(db, id);
  if (!workout) return null;
  const [track, detail, maxHr, previous] = await Promise.all([
    readTrack(db, keyring, id).catch(() => null),
    readDetail(db, keyring, id),
    observedMaxHr(db),
    workout.status === "done" ? previousComparable(db, workout) : Promise.resolve(null),
  ]);
  return {
    workout,
    coordinates: track && track.length > 1 ? track.map((p) => [p.lon, p.lat]) : null,
    profile: track ? elevationProfile(track) : null,
    comparison: previous ? compareWorkouts(workout, previous) : null,
    detail,
    maxHr,
  };
}
