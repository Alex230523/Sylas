import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { fromStoredTrack, simplifyTrack, type StoredTrack } from "./tracks";
import { TRACK_CONTEXT } from "./treks";

export type RunRoute = { id: string; title: string; day: string; distanceM: number | null; coordinates: [number, number][] };

/**
 * Les parcours des dernières sorties de course qui ont une trace (carte de l'onglet Course). Chaque trace
 * est allégée à 200 points : la carte montre où l'on court, pas le détail d'une sortie (sa fiche l'a).
 * Une trace illisible (clé changée) est passée, sans faire tomber la page.
 */
export async function recentRunRoutes(db: Queryable, keyring: Keyring, limit = 40): Promise<RunRoute[]> {
  const { rows } = await db.query<{ id: string; title: string; started_at: Date; distance_m: string | null; points_enc: string }>(
    `SELECT w.item_id AS id, i.title, w.started_at, w.distance_m, t.points_enc
       FROM workouts w JOIN items i ON i.id = w.item_id JOIN workout_tracks t ON t.workout_item_id = w.item_id
      WHERE i.archived_at IS NULL AND w.status = 'done' AND w.sport = 'running'
      ORDER BY w.started_at DESC LIMIT $1`,
    [limit],
  );
  return rows.flatMap((r) => {
    try {
      const points = fromStoredTrack(JSON.parse(decryptField(keyring, r.points_enc, TRACK_CONTEXT(r.id))) as StoredTrack);
      const coordinates = simplifyTrack(points, 15, 200).map((p): [number, number] => [p.lon, p.lat]);
      if (coordinates.length < 2) return [];
      return [
        {
          id: r.id,
          title: r.title,
          day: localDate(r.started_at),
          distanceM: r.distance_m === null ? null : Number(r.distance_m),
          coordinates,
        },
      ];
    } catch {
      return [];
    }
  });
}
