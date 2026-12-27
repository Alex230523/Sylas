import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { haversineKm } from "./geo";
import { normName } from "./names";
import { assetIdSchema } from "./photos";
import { getPlace, type Place } from "./places";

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
 * Sans choix d'Alex, la couverture se refait à chaque lecture : une photo
 * favorite d'abord, puis la plus récente. Alex peut en choisir une parmi les
 * photos prises ici (`places.cover_asset_id`) ; un choix qui ne désigne plus
 * une photo prise ici est ignoré. L'image elle-même passe par la route privée
 * des photos de voyage.
 */
export const PLACE_PHOTO_KM = 10;
/** Combien de photos la fiche propose pour choisir la couverture. */
export const PLACE_GALLERY_SIZE = 24;

export type PlacePhoto = { assetId: string; tripId: string; day: string; favorite: boolean; km: number | null };
export type PlacePhotos = {
  /** Photos prises ici (vidéos exclues). */
  total: number;
  favorites: number;
  cover: PlacePhoto | null;
  /** La couverture est celle qu'Alex a choisie (sinon : le choix automatique). */
  chosen: boolean;
  /** De quoi choisir : les photos prises ici, favorites d'abord puis les plus récentes, `PLACE_GALLERY_SIZE` au plus. */
  gallery: PlacePhoto[];
  /** Les voyages d'où viennent ces photos, du plus récent au plus ancien. */
  trips: { id: string; title: string; photos: number }[];
  /** Comment le lieu et les photos ont été rapprochés. */
  by: "position" | "city" | "none";
};

const EMPTY: PlacePhotos = { total: 0, favorites: 0, cover: null, chosen: false, gallery: [], trips: [], by: "none" };

/** Favorite d'abord, puis la plus récente, puis la plus proche ; l'identifiant départage pour un ordre stable. */
export function rankPlacePhotos<P extends PlacePhoto>(photos: readonly P[]): P[] {
  return [...photos].sort(
    (a, b) =>
      Number(b.favorite) - Number(a.favorite) ||
      b.day.localeCompare(a.day) ||
      (a.km ?? 0) - (b.km ?? 0) ||
      a.assetId.localeCompare(b.assetId),
  );
}

/** La couverture : celle qu'Alex a choisie si elle est toujours une photo prise ici, sinon la première du classement. */
export function pickPlaceCover(photos: readonly PlacePhoto[], chosenAssetId: string | null = null): PlacePhoto | null {
  return (chosenAssetId && photos.find((p) => p.assetId === chosenAssetId)) || rankPlacePhotos(photos)[0] || null;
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

/** `id` absent (un lieu décrit, pas lu en base) : pas de choix gardé, donc le choix automatique. */
type PlaceForPhotos = Pick<Place, "kind" | "name" | "city" | "countryCode" | "latitude" | "longitude"> & { id?: string };
type PhotoHere = PlacePhoto & { title: string };

/** Les photos prises dans ce lieu ; null : ce lieu ne peut pas en avoir (pays, région, ni position ni pays). */
async function photosHere(db: Queryable, place: PlaceForPhotos): Promise<{ here: PhotoHere[]; located: boolean } | null> {
  if (place.kind === "country" || place.kind === "region") return null;
  const located = place.latitude !== null && place.longitude !== null;
  if (!located && !place.countryCode) return null;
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
  const here: PhotoHere[] = [];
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
  return { here, located };
}

const plain = (p: PlacePhoto): PlacePhoto => ({ assetId: p.assetId, tripId: p.tripId, day: p.day, favorite: p.favorite, km: p.km });

export async function placePhotos(db: Queryable, place: PlaceForPhotos): Promise<PlacePhotos> {
  const found = await photosHere(db, place);
  if (!found) return EMPTY;
  const { here, located } = found;
  if (!here.length) return { ...EMPTY, by: located ? "position" : "city" };
  const chosenId = place.id
    ? ((await db.query<{ cover_asset_id: string | null }>(`SELECT cover_asset_id FROM places WHERE item_id = $1`, [place.id])).rows[0]
        ?.cover_asset_id ?? null)
    : null;
  const trips = new Map<string, { id: string; title: string; photos: number; last: string }>();
  for (const p of here) {
    const trip = trips.get(p.tripId) ?? { id: p.tripId, title: p.title, photos: 0, last: p.day };
    trip.photos += 1;
    if (p.day > trip.last) trip.last = p.day;
    trips.set(p.tripId, trip);
  }
  const cover = pickPlaceCover(here, chosenId);
  const ranked = rankPlacePhotos(here);
  // La couverture en cours est toujours proposée, même si elle est loin dans le classement.
  const gallery = ranked.slice(0, PLACE_GALLERY_SIZE);
  if (cover && !gallery.some((p) => p.assetId === cover.assetId)) gallery[gallery.length - 1] = cover as PhotoHere;
  return {
    total: here.length,
    favorites: here.filter((p) => p.favorite).length,
    cover: cover && plain(cover),
    chosen: cover !== null && cover.assetId === chosenId,
    gallery: gallery.map(plain),
    trips: [...trips.values()]
      .sort((a, b) => b.last.localeCompare(a.last) || a.id.localeCompare(b.id))
      .map(({ id, title, photos }) => ({ id, title, photos })),
    by: located ? "position" : "city",
  };
}

/**
 * La couverture d'un lieu choisie par Alex : une photo prise ici, ou `null` pour revenir au choix automatique.
 * Seul l'identifiant de la photo est gardé. L'événement dit que la couverture a changé, pas laquelle.
 */
export async function setPlaceCover(db: Queryable, placeId: string, assetId: string | null, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const place = await getPlace(client, placeId);
    if (!place) throw new AppError("NOT_FOUND", "lieu introuvable");
    if (assetId !== null) {
      const found = await photosHere(client, place);
      if (!found?.here.some((p) => p.assetId === assetIdSchema.parse(assetId)))
        throw new AppError("NOT_FOUND", "Cette photo n'a pas été prise dans ce lieu.");
    }
    await client.query(`UPDATE places SET cover_asset_id = $2 WHERE item_id = $1`, [placeId, assetId]);
    await emitEvent(client, { type: "item.updated", actor, itemId: placeId, payload: { fields: ["cover"] } });
  });
}
