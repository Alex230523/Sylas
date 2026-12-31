import type { Queryable } from "../../lib/db";

/**
 * Cache Strava, côté module Sport (ADR 0028). Politique de l'API Strava :
 * données gardées 7 JOURS AU PLUS (§ 6.2), pas d'index persistant ni de
 * données dérivées (§ 5.4, § 5.5), aucun usage par une IA (§ 5.3), affichées
 * à Alex seul (§ 2.3).
 *
 * Donc : jamais un élément (ni ⌘K, ni liens, ni journal du soir, ni
 * briefing), jamais chez Claude, purgé chaque heure par le worker. Le
 * connecteur (src/connectors/strava.ts) remplit ces tables ; les écrans les
 * lisent ici.
 */
export const STRAVA_CACHE_DAYS = 7;

export type StravaActivity = {
  id: string;
  name: string;
  sportType: string;
  startedAt: Date;
  distanceM: number | null;
  movingSeconds: number | null;
  elevationGainM: number | null;
  kudos: number | null;
  achievements: number | null;
  gearId: string | null;
};

export type StravaGear = { id: string; kind: "bike" | "shoes"; name: string; distanceM: number };

const cutoff = (now: Date) => new Date(now.getTime() - STRAVA_CACHE_DAYS * 86_400_000);

/** Activités des 7 derniers jours, encore dans le cache. */
export async function listStravaActivities(db: Queryable, now = new Date()): Promise<StravaActivity[]> {
  return (
    await db.query<{
      id: string;
      name: string;
      sport_type: string;
      started_at: Date;
      distance_m: number | null;
      moving_seconds: number | null;
      elevation_gain_m: number | null;
      kudos: number | null;
      achievements: number | null;
      gear_id: string | null;
    }>(
      `SELECT id, name, sport_type, started_at, distance_m, moving_seconds, elevation_gain_m, kudos, achievements, gear_id
         FROM strava_activities WHERE fetched_at >= $1 AND started_at >= $1 ORDER BY started_at DESC`,
      [cutoff(now)],
    )
  ).rows.map((r) => ({
    id: r.id,
    name: r.name,
    sportType: r.sport_type,
    startedAt: r.started_at,
    distanceM: r.distance_m,
    movingSeconds: r.moving_seconds,
    elevationGainM: r.elevation_gain_m,
    kudos: r.kudos,
    achievements: r.achievements,
    gearId: r.gear_id,
  }));
}

export async function listStravaGear(db: Queryable, now = new Date()): Promise<StravaGear[]> {
  return (
    await db.query<{ id: string; kind: "bike" | "shoes"; name: string; distance_m: string }>(
      `SELECT id, kind, name, distance_m FROM strava_gear WHERE fetched_at >= $1 ORDER BY kind, name`,
      [cutoff(now)],
    )
  ).rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, distanceM: Number(r.distance_m) }));
}

/**
 * Range les activités lues chez Strava (connecteur) : une activité relue
 * remplace la précédente et repart pour 7 jours au plus. Retourne le nombre
 * d'activités nouvelles dans le cache.
 */
export async function saveStravaActivities(
  db: Queryable,
  connectorId: string,
  activities: readonly StravaActivity[],
  now = new Date(),
): Promise<number> {
  let fresh = 0;
  for (const a of activities) {
    if (a.startedAt < cutoff(now)) continue;
    const result = await db.query<{ inserted: boolean }>(
      `INSERT INTO strava_activities (id, connector_id, name, sport_type, started_at, distance_m, moving_seconds, elevation_gain_m, kudos,
                                      achievements, gear_id, fetched_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET connector_id = EXCLUDED.connector_id, name = EXCLUDED.name, sport_type = EXCLUDED.sport_type,
         started_at = EXCLUDED.started_at, distance_m = EXCLUDED.distance_m, moving_seconds = EXCLUDED.moving_seconds,
         elevation_gain_m = EXCLUDED.elevation_gain_m, kudos = EXCLUDED.kudos, achievements = EXCLUDED.achievements,
         gear_id = EXCLUDED.gear_id, fetched_at = EXCLUDED.fetched_at
       RETURNING (xmax = 0) AS inserted`,
      [
        a.id,
        connectorId,
        a.name.slice(0, 300),
        a.sportType.slice(0, 60),
        a.startedAt,
        a.distanceM,
        a.movingSeconds,
        a.elevationGainM,
        a.kudos,
        a.achievements,
        a.gearId,
        now,
      ],
    );
    if (result.rows[0]?.inserted) fresh++;
  }
  return fresh;
}

/** Remplace le matériel Strava gardé pour ce connecteur (compteurs du jour). */
export async function saveStravaGear(db: Queryable, connectorId: string, gear: readonly StravaGear[], now = new Date()): Promise<void> {
  await db.query(`DELETE FROM strava_gear WHERE connector_id = $1`, [connectorId]);
  for (const g of gear) {
    await db.query(
      `INSERT INTO strava_gear (id, connector_id, kind, name, distance_m, fetched_at) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET connector_id = EXCLUDED.connector_id, kind = EXCLUDED.kind, name = EXCLUDED.name,
         distance_m = EXCLUDED.distance_m, fetched_at = EXCLUDED.fetched_at`,
      [g.id, connectorId, g.kind, g.name.slice(0, 200), Math.max(0, Math.round(g.distanceM)), now],
    );
  }
}

/** La source des notifications tirées du cache Strava : elles s'effacent avec lui (voir `purgeStravaCache`). */
export const STRAVA_NOTIFICATION_SOURCE = "strava";

/**
 * Purge : tout ce qui a été lu il y a plus de 7 jours, et toute activité de plus de 7 jours. Le rappel « course
 * bientôt plus visible » part avec : il dit qu'une course existait chez Strava, il ne se garde donc pas plus
 * longtemps qu'elle (accord de l'API : rien de gardé ni de dérivé au-delà de 7 jours, ADR 0028).
 */
export async function purgeStravaCache(
  db: Queryable,
  now = new Date(),
): Promise<{ activities: number; gear: number; notifications: number }> {
  const limit = cutoff(now);
  const activities = await db.query(`DELETE FROM strava_activities WHERE fetched_at < $1 OR started_at < $1`, [limit]);
  const gear = await db.query(`DELETE FROM strava_gear WHERE fetched_at < $1`, [limit]);
  const notifications = await db.query(`DELETE FROM notifications WHERE source = $1 AND created_at < $2`, [
    STRAVA_NOTIFICATION_SOURCE,
    limit,
  ]);
  return { activities: activities.rowCount ?? 0, gear: gear.rowCount ?? 0, notifications: notifications.rowCount ?? 0 };
}

/** Lien « Voir sur Strava » (exigé par les règles de marque de Strava à côté de leurs données). */
export function stravaActivityUrl(id: string): string {
  return `https://www.strava.com/activities/${encodeURIComponent(id)}`;
}
