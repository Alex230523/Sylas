import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { addDays, localDate } from "../../lib/time";
import { countryCodeFromName } from "./countries";
import { photoCities } from "./geo";
import { upsertPhotoPlace } from "./places";

/**
 * Photos des voyages, lues dans Immich (ADR 0030). SYLAS ne garde QUE des
 * métadonnées (jour, GPS, ville, pays, vidéo, favorite) : l'image reste
 * dans Immich et ne s'affiche que par la route qui y ajoute la clé d'API.
 *
 * Une lecture remplace toutes les photos du voyage (rejouable, sans
 * doublon) ; les villes des photos deviennent des lieux visités (pins de la
 * carte) et, pour un voyage sans itinéraire, ses étapes.
 */
export type PhotoAsset = {
  /** Identifiant de l'asset dans Immich (UUID). */
  id: string;
  /** Instant de la prise de vue (UTC). */
  takenAt: Date;
  /** Jour de la prise de vue à l'heure locale de la photo (AAAA-MM-JJ). */
  localDay: string;
  latitude: number | null;
  longitude: number | null;
  city: string | null;
  region: string | null;
  country: string | null;
  video: boolean;
  favorite: boolean;
};

/** Ce que SYLAS demande à Immich (implémenté par src/connectors/immich/api.ts, imité dans les tests). */
export type PhotoRemote = {
  /** Photos et vidéos de la photothèque prises entre deux instants ([from, to[), dans l'ordre. */
  assetsTakenBetween(from: Date, to: Date): Promise<PhotoAsset[]>;
  /** Vignette (« thumbnail ») ou aperçu (« preview ») d'une photo. */
  thumbnail(assetId: string, size: "thumbnail" | "preview"): Promise<{ contentType: string; body: ArrayBuffer } | null>;
};

export class ImmichAuthError extends Error {
  constructor(message = "Immich refuse la clé d'API") {
    super(message);
    this.name = "ImmichAuthError";
  }
}

/** Au-delà, un voyage garde ses favorites puis ses premières photos : la page reste légère. */
export const MAX_TRIP_PHOTOS = 5000;

export const assetIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, "photo inconnue");

/**
 * Fenêtre de recherche dans Immich pour des jours LOCAUX, élargie d'un jour
 * de chaque côté (les photos « au bord », voir `edgePhotoCounts`) : de minuit
 * de la veille du départ à UTC+14 jusqu'à minuit du surlendemain du retour à
 * UTC−12. Large exprès (photos prises à l'autre bout du monde) ; le tri fin se
 * fait ensuite sur le jour local de chaque photo.
 */
export function tripPhotoWindow(startsOn: string, endsOn: string): { from: Date; to: Date } {
  return { from: new Date(`${addDays(startsOn, -1)}T00:00:00+14:00`), to: new Date(`${addDays(endsOn, 2)}T00:00:00-12:00`) };
}

/**
 * Photos de la veille du départ et du lendemain du retour prises dans une
 * ville où le voyage a déjà des photos : souvent un fuseau, un vol de nuit
 * ou une date saisie d'un jour trop court. Elles ne sont pas rangées d'office
 * (la veille, Alex photographie aussi sa vie de tous les jours) : la fiche du
 * voyage propose d'élargir ses dates. Une photo sans ville ne compte pas.
 */
export function edgePhotoCounts(
  assets: readonly PhotoAsset[],
  kept: readonly PhotoAsset[],
  startsOn: string,
  endsOn: string,
): { before: number; after: number } {
  const place = (a: PhotoAsset) => (a.city ? `${a.city.trim().toLowerCase()}|${(a.country ?? "").trim().toLowerCase()}` : null);
  const tripPlaces = new Set(kept.map(place).filter((p): p is string => p !== null));
  const dayBefore = addDays(startsOn, -1);
  const dayAfter = addDays(endsOn, 1);
  const seen = new Set<string>();
  let before = 0;
  let after = 0;
  for (const asset of assets) {
    const key = place(asset);
    if (seen.has(asset.id) || key === null || !tripPlaces.has(key)) continue;
    seen.add(asset.id);
    if (asset.localDay === dayBefore) before++;
    else if (asset.localDay === dayAfter) after++;
  }
  return { before, after };
}

/** Garde les photos des jours du voyage, sans doublon, favorites d'abord si elles sont trop nombreuses. */
export function selectTripAssets(assets: readonly PhotoAsset[], startsOn: string, endsOn: string): PhotoAsset[] {
  const seen = new Set<string>();
  const kept = assets.filter((a) => {
    if (seen.has(a.id) || a.localDay < startsOn || a.localDay > endsOn || !assetIdSchema.safeParse(a.id).success) return false;
    seen.add(a.id);
    return true;
  });
  if (kept.length <= MAX_TRIP_PHOTOS) return kept.sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
  const favorites = kept.filter((a) => a.favorite);
  const others = kept.filter((a) => !a.favorite);
  return [...favorites, ...others].slice(0, MAX_TRIP_PHOTOS).sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
}

/** Photo de couverture : une favorite, sinon une photo géolocalisée, sinon la première ; jamais une vidéo si une photo existe. */
export function pickCover(assets: readonly PhotoAsset[]): string | null {
  const images = assets.filter((a) => !a.video);
  const pool = images.length ? images : assets;
  return (pool.find((a) => a.favorite) ?? pool.find((a) => a.latitude !== null) ?? pool[0])?.id ?? null;
}

export type PhotoReadResult = {
  photos: number;
  places: number;
  newPlaces: number;
  discovered: number;
  stopsAdded: number;
  /** Photos au bord des dates, dans une ville du voyage (`edgePhotoCounts`). */
  edge: { before: number; after: number };
};

/**
 * Range les photos lues dans Immich pour un voyage daté : remplace les
 * précédentes, note les villes visitées, garde la couverture choisie par Alex
 * si elle est toujours là.
 */
export async function applyTripPhotos(
  db: Queryable,
  tripId: string,
  assets: readonly PhotoAsset[],
  actor: Actor,
): Promise<PhotoReadResult> {
  return withTransaction(db, async (client) => {
    const trip = (
      await client.query<{ starts_on: string | null; ends_on: string | null; cover_asset_id: string | null }>(
        `SELECT t.starts_on::text, t.ends_on::text, t.cover_asset_id FROM trips t JOIN items i ON i.id = t.item_id
          WHERE t.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF t`,
        [tripId],
      )
    ).rows[0];
    if (!trip) throw new AppError("NOT_FOUND", "voyage introuvable");
    if (!trip.starts_on || !trip.ends_on) throw new AppError("INVALID_INPUT", "un voyage sans dates n'a pas de photos");
    const kept = selectTripAssets(assets, trip.starts_on, trip.ends_on);
    const edge = edgePhotoCounts(assets, kept, trip.starts_on, trip.ends_on);

    await client.query(`DELETE FROM trip_photos WHERE trip_id = $1`, [tripId]);
    if (kept.length) {
      await client.query(
        `INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day, latitude, longitude, city, region, country, country_code, video, favorite)
         SELECT $1::uuid, * FROM unnest($2::text[], $3::timestamptz[], $4::date[], $5::float8[], $6::float8[], $7::text[], $8::text[],
                                  $9::text[], $10::text[], $11::bool[], $12::bool[])`,
        [
          tripId,
          kept.map((a) => a.id),
          kept.map((a) => a.takenAt.toISOString()),
          kept.map((a) => a.localDay),
          kept.map((a) => a.latitude),
          kept.map((a) => a.longitude),
          kept.map((a) => a.city?.slice(0, 160) || null),
          kept.map((a) => a.region?.slice(0, 160) || null),
          kept.map((a) => a.country?.slice(0, 160) || null),
          kept.map((a) => countryCodeFromName(a.country)),
          kept.map((a) => a.video),
          kept.map((a) => a.favorite),
        ],
      );
    }
    const keepCover = trip.cover_asset_id !== null && kept.some((a) => a.id === trip.cover_asset_id);
    await client.query(
      `UPDATE trips SET photos_synced_at = now(), cover_asset_id = $2, edge_photos_before = $3, edge_photos_after = $4 WHERE item_id = $1`,
      [tripId, keepCover ? trip.cover_asset_id : pickCover(kept), edge.before, edge.after],
    );

    const cities = photoCities(kept);
    let newPlaces = 0;
    let discovered = 0;
    const placeIds: { id: string; firstDay: string; lastDay: string }[] = [];
    for (const city of cities) {
      const place = await upsertPhotoPlace(client, city, actor);
      if (place.created) newPlaces++;
      if (place.discovered) discovered++;
      placeIds.push({ id: place.id, firstDay: city.firstDay, lastDay: city.lastDay });
    }

    // Un voyage sans itinéraire prend celui de ses photos ; un itinéraire existant n'est jamais touché.
    let stopsAdded = 0;
    const hasStops = (await client.query(`SELECT 1 FROM trip_stops WHERE trip_id = $1 LIMIT 1`, [tripId])).rowCount;
    if (!hasStops) {
      const live = (
        await client.query<{ item_id: string }>(
          `SELECT p.item_id FROM places p JOIN items i ON i.id = p.item_id WHERE p.item_id = ANY($1::uuid[]) AND i.archived_at IS NULL`,
          [placeIds.map((p) => p.id)],
        )
      ).rows.map((r) => r.item_id);
      for (const [position, place] of placeIds.filter((p) => live.includes(p.id)).entries()) {
        await client.query(`INSERT INTO trip_stops (trip_id, place_id, position, arrive_on, leave_on) VALUES ($1, $2, $3, $4, $5)`, [
          tripId,
          place.id,
          position,
          place.firstDay,
          place.lastDay,
        ]);
        stopsAdded++;
      }
    }
    await emitEvent(client, { type: "travel.photos_read", actor, itemId: tripId, payload: { photos: kept.length, places: cities.length } });
    return { photos: kept.length, places: cities.length, newPlaces, discovered, stopsAdded, edge };
  });
}

/**
 * Voyages dont les photos sont à (re)lire : jamais lues, ou en cours / finis
 * depuis moins de 30 jours (les photos arrivent encore) et lues il y a plus
 * de 6 heures. Les plus en retard d'abord.
 */
export async function tripsNeedingPhotos(
  db: Queryable,
  today = localDate(),
  limit = 5,
): Promise<{ id: string; startsOn: string; endsOn: string }[]> {
  return (
    await db.query<{ item_id: string; starts_on: string; ends_on: string }>(
      `SELECT t.item_id, t.starts_on::text, t.ends_on::text FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.starts_on IS NOT NULL AND t.starts_on <= $1::date
          AND (t.photos_synced_at IS NULL
               OR (t.ends_on >= $1::date - 30 AND t.photos_synced_at < now() - interval '6 hours'))
        ORDER BY t.photos_synced_at NULLS FIRST, t.starts_on DESC, t.item_id
        LIMIT $2`,
      [today, limit],
    )
  ).rows.map((r) => ({ id: r.item_id, startsOn: r.starts_on, endsOn: r.ends_on }));
}

/** « Relire les photos » : le voyage repasse en tête de la prochaine lecture. */
export async function requestTripPhotos(db: Queryable, tripId: string): Promise<void> {
  const updated = await db.query(
    `UPDATE trips SET photos_synced_at = NULL FROM items i WHERE i.id = trips.item_id AND trips.item_id = $1 AND i.archived_at IS NULL
        AND trips.starts_on IS NOT NULL`,
    [tripId],
  );
  if (!updated.rowCount) throw new AppError("NOT_FOUND", "voyage introuvable ou sans dates");
}

export type TripPhoto = {
  assetId: string;
  takenAt: Date;
  localDay: string;
  city: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  video: boolean;
  favorite: boolean;
};

export async function listTripPhotos(db: Queryable, tripId: string, limit = 500): Promise<TripPhoto[]> {
  return (
    await db.query<{
      asset_id: string;
      taken_at: Date;
      local_day: string;
      city: string | null;
      country_code: string | null;
      latitude: number | null;
      longitude: number | null;
      video: boolean;
      favorite: boolean;
    }>(
      `SELECT asset_id, taken_at, local_day::text, city, country_code, latitude, longitude, video, favorite
         FROM trip_photos WHERE trip_id = $1 ORDER BY taken_at, asset_id LIMIT $2`,
      [tripId, limit],
    )
  ).rows.map((r) => ({
    assetId: r.asset_id,
    takenAt: r.taken_at,
    localDay: r.local_day,
    city: r.city,
    countryCode: r.country_code,
    latitude: r.latitude,
    longitude: r.longitude,
    video: r.video,
    favorite: r.favorite,
  }));
}

/** Photos par jour (nombre et villes) : le fil du carnet de voyage. */
export async function photoDays(db: Queryable, tripId: string): Promise<{ day: string; photos: number; cities: string[] }[]> {
  return (
    await db.query<{ day: string; photos: number; cities: string[] | null }>(
      `SELECT local_day::text AS day, count(*)::int AS photos,
              array_agg(DISTINCT city ORDER BY city) FILTER (WHERE city IS NOT NULL) AS cities
         FROM trip_photos WHERE trip_id = $1 GROUP BY local_day ORDER BY local_day`,
      [tripId],
    )
  ).rows.map((r) => ({ day: r.day, photos: r.photos, cities: r.cities ?? [] }));
}

/**
 * Une photo que SYLAS peut montrer : rattachée à un voyage qui existe. La route
 * des vignettes refuse toute autre adresse (elle ne sert pas de passe-partout vers Immich).
 */
export async function isKnownPhoto(db: Queryable, assetId: string): Promise<boolean> {
  if (!assetIdSchema.safeParse(assetId).success) return false;
  return Boolean(
    (
      await db.query(
        `SELECT 1 FROM trip_photos ph JOIN items i ON i.id = ph.trip_id WHERE ph.asset_id = $1 AND i.archived_at IS NULL LIMIT 1`,
        [assetId],
      )
    ).rowCount,
  );
}

export async function setTripCover(db: Queryable, tripId: string, assetId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const known = await client.query(`SELECT 1 FROM trip_photos WHERE trip_id = $1 AND asset_id = $2`, [
      tripId,
      assetIdSchema.parse(assetId),
    ]);
    if (!known.rowCount) throw new AppError("NOT_FOUND", "photo introuvable dans ce voyage");
    await client.query(`UPDATE trips SET cover_asset_id = $2 WHERE item_id = $1`, [tripId, assetId]);
    await emitEvent(client, { type: "item.updated", actor, itemId: tripId, payload: { fields: ["cover"] } });
  });
}

/** Immich est-il branché et actif ? (le carnet attend alors les photos relues après le voyage). */
export async function immichEnabled(db: Queryable): Promise<boolean> {
  return Boolean((await db.query(`SELECT 1 FROM connectors WHERE kind = 'immich' AND enabled LIMIT 1`)).rowCount);
}
