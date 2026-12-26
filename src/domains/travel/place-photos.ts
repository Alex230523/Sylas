import type { Queryable } from "../../lib/db";
import { haversineKm } from "./geo";
import { normName } from "./names";
import type { Place } from "./places";

/**
 * Atlas : les photos prises dans un lieu, et sa photo de couverture.
 *
 * Rien n'est lu d'Immich ici et rien n'est écrit : on relit les photos déjà
 * rattachées aux voyages (`trip_photos`), qui gardent la position de la prise
 * de vue. Une photo est « prise ici » si elle est à moins de `PLACE_PHOTO_KM`
 * du lieu ; pour un lieu sans position, si Immich lui donne la même ville dans
 * le même pays. Un pays ou une région n'ont pas de couverture : leur position
 * est un point au milieu d'un territoire, qui ne dit rien d'une photo.
 *
 * La couverture est choisie, jamais gardée : une photo favorite d'abord, puis
 * la plus récente. L'image elle-même passe par la route privée des photos de
 * voyage.
 */
export const PLACE_PHOTO_KM = 10;

export type PlacePhoto = { assetId: string; tripId: string; day: string; favorite: boolean; km: number | null };
export type PlacePhotos = {
  /** Photos prises ici (vidéos exclues). */
  total: number;
  favorites: number;
  cover: PlacePhoto | null;
  /** Les voyages d'où viennent ces photos, du plus récent au plus ancien. */
  trips: { id: string; title: string; photos: number }[];
  /** Comment le lieu et les photos ont été rapprochés. */
  by: "position" | "city" | "none";
};

const EMPTY: PlacePhotos = { total: 0, favorites: 0, cover: null, trips: [], by: "none" };

/** Favorite d'abord, puis la plus récente, puis la plus proche ; l'identifiant départage pour un choix stable. */
export function pickPlaceCover(photos: readonly PlacePhoto[]): PlacePhoto | null {
  return (
    [...photos].sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        b.day.localeCompare(a.day) ||
        (a.km ?? 0) - (b.km ?? 0) ||
        a.assetId.localeCompare(b.assetId),
    )[0] ?? null
  );
}

type Row = {
  asset_id: string;
  trip_id: string;
  title: string;
  day: string;
  favorite: boolean;
  latitude: number | null;
  longitude: number | null;
  city: string | null;
};

export async function placePhotos(
  db: Queryable,
  place: Pick<Place, "kind" | "name" | "city" | "countryCode" | "latitude" | "longitude">,
): Promise<PlacePhotos> {
  if (place.kind === "country" || place.kind === "region") return EMPTY;
  const located = place.latitude !== null && place.longitude !== null;
  if (!located && !place.countryCode) return EMPTY;
  const base = `SELECT p.asset_id, p.trip_id::text, i.title, p.local_day::text AS day, p.favorite, p.latitude, p.longitude, p.city
                  FROM trip_photos p JOIN items i ON i.id = p.trip_id
                 WHERE i.archived_at IS NULL AND NOT p.video`;
  const rows = located
    ? (
        await db.query<Row>(
          // Un carré large d'abord (l'index n'a pas à connaître la sphère), la distance exacte ensuite.
          `${base} AND p.latitude BETWEEN $1::float8 - 0.2 AND $1::float8 + 0.2 AND p.longitude BETWEEN $2::float8 - 0.5 AND $2::float8 + 0.5
           ORDER BY p.taken_at DESC LIMIT 5000`,
          [place.latitude, place.longitude],
        )
      ).rows
    : (
        await db.query<Row>(`${base} AND p.country_code = $1 AND p.city IS NOT NULL ORDER BY p.taken_at DESC LIMIT 5000`, [
          place.countryCode,
        ])
      ).rows;
  const names = new Set([place.name, place.city].filter((n): n is string => Boolean(n)).map(normName));
  const here: (PlacePhoto & { title: string })[] = [];
  for (const r of rows) {
    if (located) {
      const km = haversineKm(
        { latitude: place.latitude!, longitude: place.longitude! },
        { latitude: r.latitude!, longitude: r.longitude! },
      );
      if (km <= PLACE_PHOTO_KM) here.push({ assetId: r.asset_id, tripId: r.trip_id, day: r.day, favorite: r.favorite, km, title: r.title });
    } else if (names.has(normName(r.city!)))
      here.push({ assetId: r.asset_id, tripId: r.trip_id, day: r.day, favorite: r.favorite, km: null, title: r.title });
  }
  if (!here.length) return { ...EMPTY, by: located ? "position" : "city" };
  const trips = new Map<string, { id: string; title: string; photos: number; last: string }>();
  for (const p of here) {
    const trip = trips.get(p.tripId) ?? { id: p.tripId, title: p.title, photos: 0, last: p.day };
    trip.photos += 1;
    if (p.day > trip.last) trip.last = p.day;
    trips.set(p.tripId, trip);
  }
  const cover = pickPlaceCover(here);
  return {
    total: here.length,
    favorites: here.filter((p) => p.favorite).length,
    cover: cover && { assetId: cover.assetId, tripId: cover.tripId, day: cover.day, favorite: cover.favorite, km: cover.km },
    trips: [...trips.values()]
      .sort((a, b) => b.last.localeCompare(a.last) || a.id.localeCompare(b.id))
      .map(({ id, title, photos }) => ({ id, title, photos })),
    by: located ? "position" : "city",
  };
}
