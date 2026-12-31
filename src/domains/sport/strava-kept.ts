import type { Queryable } from "../../lib/db";
import { STRAVA_CACHE_DAYS, type StravaActivity } from "./strava";

/**
 * « Vue chez Strava, pas encore gardée » (29/12/2026) : les courses du cache Strava (7 jours, affichage seul)
 * qui n'ont pas de séance dans SYLAS. Une simple comparaison faite à l'affichage : rien n'est copié du cache
 * vers le journal (accord de l'API Strava, ADR 0028). La course se garde par Apple Santé ou par un fichier.
 */

const TWIN_MS = 15 * 60_000;

export const isStravaRun = (sportType: string) => /run/i.test(sportType);

export type UnkeptActivity = StravaActivity & {
  /** Jours avant que SYLAS ne puisse plus la montrer (0 : aujourd'hui). */
  daysLeft: number;
};

/** Pur : les activités sans séance qui commence à 15 minutes près. */
export function unkeptActivities(
  activities: readonly StravaActivity[],
  workoutStarts: readonly Date[],
  now = new Date(),
): UnkeptActivity[] {
  const starts = workoutStarts.map((d) => d.getTime());
  return activities
    .filter((a) => !starts.some((s) => Math.abs(s - a.startedAt.getTime()) <= TWIN_MS))
    .map((a) => ({
      ...a,
      daysLeft: Math.max(0, Math.ceil((a.startedAt.getTime() + STRAVA_CACHE_DAYS * 86_400_000 - now.getTime()) / 86_400_000) - 1),
    }));
}

/**
 * Rappel de la veille : les courses que SYLAS ne pourra plus montrer dans les 30 heures. Le rappel part une fois
 * par jour à 18 h : 30 heures couvrent jusqu'au lendemain minuit, aucune course ne passe entre deux rappels.
 */
export const LEAVING_SOON_MS = 30 * 3_600_000;

export function leavingSoon<T extends { startedAt: Date }>(unkept: readonly T[], now = new Date()): T[] {
  return unkept.filter((a) => a.startedAt.getTime() + STRAVA_CACHE_DAYS * 86_400_000 - now.getTime() <= LEAVING_SOON_MS);
}

/** Les débuts des courses gardées sur la fenêtre du cache. */
export async function recentRunStarts(db: Queryable, now = new Date()): Promise<Date[]> {
  const rows = await db.query<{ started_at: Date }>(
    `SELECT w.started_at FROM workouts w JOIN items i ON i.id = w.item_id
      WHERE i.archived_at IS NULL AND w.sport = 'running' AND w.started_at >= $1`,
    [new Date(now.getTime() - (STRAVA_CACHE_DAYS + 1) * 86_400_000)],
  );
  return rows.rows.map((r) => r.started_at);
}
