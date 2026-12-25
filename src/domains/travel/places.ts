import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { isLocalDate } from "../../lib/time";
import { isCountryCode } from "./countries";
import { PLACE_KINDS, type PlaceKind } from "./format";
import type { PhotoCity } from "./geo";

/**
 * Lieux (élément `place`, ADR 0030) : une ville, une salle, un hôtel. Un lieu
 * VISITÉ (premier jour connu) devient un pin de la grande carte ; un lieu
 * seulement prévu (étape d'un voyage à venir) n'en est pas encore un.
 *
 * Les visites se notent depuis les photos d'Immich, les étapes d'un voyage
 * passé, un billet ou une saisie d'Alex. Le premier lieu visité d'un pays
 * émet `travel.country_discovered` (le Hall of Fame en fait un trophée).
 */
/** `rides` : ville tirée de l'export Uber ou Bolt (lot 20, `rides.ts`). */
/** `pin_traveler` : épingle importée d'un export Pin Traveler (atlas, `pin-traveler-import.ts`). */
export type PlaceSource = "manual" | "immich" | "booking" | "rides" | "pin_traveler";
/** Présence sans visite datée : à confirmer, confirmée par Alex, ou souhait. `null` : elle se lit dans les jours de visite. */
export type PlacePresence = "to_confirm" | "confirmed" | "wishlist";

export type Place = {
  id: string;
  name: string;
  kind: PlaceKind;
  city: string | null;
  region: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  firstVisitedOn: string | null;
  lastVisitedOn: string | null;
  source: PlaceSource;
  presence: PlacePresence | null;
  /** Favori et note de 1 à 5 : donnés par Alex seulement. */
  favorite: boolean;
  rating: number | null;
};

type PlaceRow = {
  item_id: string;
  title: string;
  kind: PlaceKind;
  city: string | null;
  region: string | null;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
  first_visited_on: string | null;
  last_visited_on: string | null;
  source: PlaceSource;
  presence: PlacePresence | null;
  favorite: boolean;
  rating: number | null;
};

const SELECT = `SELECT p.item_id, i.title, p.kind, p.city, p.region, p.country_code, p.latitude, p.longitude,
                       p.first_visited_on::text, p.last_visited_on::text, p.source, p.presence, p.favorite, p.rating
                  FROM places p JOIN items i ON i.id = p.item_id`;

function toPlace(r: PlaceRow): Place {
  return {
    id: r.item_id,
    name: r.title,
    kind: r.kind,
    city: r.city,
    region: r.region,
    countryCode: r.country_code,
    latitude: r.latitude,
    longitude: r.longitude,
    firstVisitedOn: r.first_visited_on,
    lastVisitedOn: r.last_visited_on,
    source: r.source,
    presence: r.presence,
    favorite: r.favorite,
    rating: r.rating,
  };
}

const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const countryCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, "code de pays à deux lettres")
  .transform((v) => v.toUpperCase())
  .refine(isCountryCode, "pays inconnu");

const coordinates = {
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
};
const pairedCoordinates = (p: { latitude?: number | null; longitude?: number | null }) =>
  (p.latitude === null || p.latitude === undefined) === (p.longitude === null || p.longitude === undefined);

export const placeInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    kind: z.enum(PLACE_KINDS).default("city"),
    city: optionalText(160),
    region: optionalText(160),
    countryCode: countryCodeSchema.nullish(),
    ...coordinates,
    /** Jour d'une visite déjà faite (une saisie d'un lieu ancien). */
    visitedOn: date.nullish(),
  })
  .refine(pairedCoordinates, { message: "latitude et longitude vont ensemble", path: ["longitude"] });

export const placePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    kind: z.enum(PLACE_KINDS).optional(),
    city: optionalText(160).optional(),
    region: optionalText(160).optional(),
    countryCode: countryCodeSchema.nullable().optional(),
    latitude: coordinates.latitude.optional(),
    longitude: coordinates.longitude.optional(),
    /** Présence sans visite datée (atlas) : confirmer « j'y suis allé », remettre à confirmer, ou souhait. */
    presence: z.enum(["to_confirm", "confirmed", "wishlist"]).nullable().optional(),
    favorite: z.boolean().optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
  })
  .refine((p) => (p.latitude === undefined) === (p.longitude === undefined) && pairedCoordinates(p), {
    message: "latitude et longitude vont ensemble",
    path: ["longitude"],
  });

/** Contexte « perso » s'il existe : un voyage est une affaire personnelle. */
export async function personalContextId(db: Queryable): Promise<string | null> {
  return (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id ?? null;
}

export async function getPlace(db: Queryable, id: string): Promise<Place | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<PlaceRow>(`${SELECT} WHERE p.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toPlace(row) : null;
}

/** Lieux non retirés : visités d'abord (les plus récents), puis seulement prévus. */
export async function listPlaces(
  db: Queryable,
  filter: { countryCode?: string; visitedOnly?: boolean; ids?: readonly string[] } = {},
): Promise<Place[]> {
  const where = ["i.archived_at IS NULL"];
  const params: unknown[] = [];
  if (filter.countryCode) {
    params.push(filter.countryCode);
    where.push(`p.country_code = $${params.length}`);
  }
  if (filter.visitedOnly) where.push("p.first_visited_on IS NOT NULL");
  if (filter.ids) {
    params.push(filter.ids.filter((id) => z.uuid().safeParse(id).success));
    where.push(`p.item_id = ANY($${params.length}::uuid[])`);
  }
  const rows = await db.query<PlaceRow>(
    `${SELECT} WHERE ${where.join(" AND ")} ORDER BY p.last_visited_on DESC NULLS LAST, i.title, p.item_id`,
    params,
  );
  return rows.rows.map(toPlace);
}

/**
 * Note une visite (du premier au dernier jour) : les jours connus s'élargissent
 * seulement. Si c'est le premier lieu visité de son pays, le pays est
 * « découvert » (une fois : un second lieu du même pays ne compte plus).
 */
export async function notePlaceVisit(
  db: Queryable,
  placeId: string,
  from: string,
  to: string,
  actor: Actor,
): Promise<{ discovered: boolean }> {
  if (!isLocalDate(from) || !isLocalDate(to) || from > to) throw new AppError("INVALID_INPUT", "jours de visite invalides");
  return withTransaction(db, async (client) => {
    const place = (
      await client.query<{ country_code: string | null; first_visited_on: string | null }>(
        `SELECT country_code, first_visited_on::text FROM places WHERE item_id = $1 FOR UPDATE`,
        [placeId],
      )
    ).rows[0];
    if (!place) throw new AppError("NOT_FOUND", "lieu introuvable");
    let discovered = false;
    if (place.country_code && place.first_visited_on === null) {
      const known = await client.query(
        `SELECT 1 FROM places p JOIN items i ON i.id = p.item_id
          WHERE p.country_code = $1 AND p.item_id <> $2 AND p.first_visited_on IS NOT NULL AND i.archived_at IS NULL LIMIT 1`,
        [place.country_code, placeId],
      );
      discovered = known.rowCount === 0;
    }
    // LEAST et GREATEST ignorent NULL : un premier passage pose simplement les deux jours.
    await client.query(
      `UPDATE places SET first_visited_on = LEAST(first_visited_on, $2::date), last_visited_on = GREATEST(last_visited_on, $3::date)
        WHERE item_id = $1`,
      [placeId, from, to],
    );
    if (discovered) await emitEvent(client, { type: "travel.country_discovered", actor, itemId: placeId, payload: {} });
    return { discovered };
  });
}

/** Lieu saisi par Alex (ou tiré d'une réservation : `source = "booking"`). */
export async function createPlace(
  db: Queryable,
  input: z.input<typeof placeInputSchema>,
  actor: Actor,
  options: { source?: "manual" | "booking"; today?: string } = {},
): Promise<string> {
  const data = placeInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      { kind: "place", title: data.name, contextId: await personalContextId(client), metadata: { module: "voyages" } },
      actor,
    );
    await client.query(
      `INSERT INTO places (item_id, kind, city, region, country_code, latitude, longitude, source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        item.id,
        data.kind,
        data.city,
        data.region,
        data.countryCode ?? null,
        data.latitude ?? null,
        data.longitude ?? null,
        options.source ?? "manual",
      ],
    );
    // Une visite « à venir » n'en est pas une : elle se notera quand le jour sera passé.
    if (data.visitedOn && (!options.today || data.visitedOn <= options.today)) {
      await notePlaceVisit(client, item.id, data.visitedOn, data.visitedOn, actor);
    }
    return item.id;
  });
}

export async function updatePlace(db: Queryable, id: string, patch: z.input<typeof placePatchSchema>, actor: Actor): Promise<void> {
  const data = placePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = await getPlace(client, id);
    if (!current) throw new AppError("NOT_FOUND", "lieu introuvable");
    const fields = await updateItem(client, id, { title: data.name }, actor, { emit: false });
    const next = {
      kind: data.kind ?? current.kind,
      city: data.city === undefined ? current.city : data.city,
      region: data.region === undefined ? current.region : data.region,
      countryCode: data.countryCode === undefined ? current.countryCode : data.countryCode,
      latitude: data.latitude === undefined ? current.latitude : (data.latitude ?? null),
      longitude: data.longitude === undefined ? current.longitude : (data.longitude ?? null),
      presence: data.presence === undefined ? current.presence : data.presence,
      favorite: data.favorite ?? current.favorite,
      rating: data.rating === undefined ? current.rating : data.rating,
    };
    for (const key of Object.keys(next) as (keyof typeof next)[]) if (next[key] !== current[key]) fields.push(key);
    if (!fields.length) return;
    await client.query(
      `UPDATE places SET kind = $2, city = $3, region = $4, country_code = $5, latitude = $6, longitude = $7, presence = $8, favorite = $9, rating = $10
        WHERE item_id = $1`,
      [id, next.kind, next.city, next.region, next.countryCode, next.latitude, next.longitude, next.presence, next.favorite, next.rating],
    );
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
  });
}

/**
 * Visite notée à la main par Alex, sur la fiche d'un lieu : un jour, ou du premier au dernier jour.
 * Jamais dans le futur : un séjour à venir se prépare par un voyage. Un lieu ne garde que son premier
 * et son dernier jour connus ; cette visite les élargit, elle ne s'ajoute pas à une liste.
 */
export const placeVisitSchema = z
  .object({ from: date, to: date.nullish() })
  .refine((v) => !v.to || v.from <= v.to, { message: "le dernier jour suit le premier", path: ["to"] });

export async function addPlaceVisit(
  db: Queryable,
  id: string,
  input: z.input<typeof placeVisitSchema>,
  actor: Actor,
  today: string,
): Promise<{ discovered: boolean }> {
  const data = placeVisitSchema.parse(input);
  const to = data.to ?? data.from;
  if (to > today) throw new AppError("INVALID_INPUT", "Une visite est un jour passé : un séjour à venir se prépare par un voyage.");
  return withTransaction(db, async (client) => {
    if (!(await getPlace(client, id))) throw new AppError("NOT_FOUND", "lieu introuvable");
    return notePlaceVisit(client, id, data.from, to, actor);
  });
}

/** Retire un lieu : il quitte la carte et les itinéraires ; le pays déjà découvert garde son trophée. */
export async function removePlace(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getPlace(client, id))) throw new AppError("NOT_FOUND", "lieu introuvable");
    await client.query(`DELETE FROM trip_stops WHERE place_id = $1`, [id]);
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "travel.place_removed", target: id });
  });
}

/**
 * Lieu tiré des photos d'Immich (une ville), repéré par sa clé « pays|région|ville » :
 * rejouer la lecture des photos ne crée pas de doublon. Alex peut le renommer
 * ou le corriger ; ses corrections sont gardées (seules les visites s'élargissent).
 */
export async function upsertPhotoPlace(
  db: Queryable,
  city: PhotoCity,
  actor: Actor,
): Promise<{ id: string; created: boolean; discovered: boolean }> {
  return withTransaction(db, async (client) => {
    const existing = (
      await client.query<{ item_id: string; archived: boolean }>(
        `SELECT p.item_id, i.archived_at IS NOT NULL AS archived FROM places p JOIN items i ON i.id = p.item_id WHERE p.external_key = $1`,
        [city.key],
      )
    ).rows[0];
    // Un lieu retiré par Alex ne revient pas tout seul.
    if (existing?.archived) return { id: existing.item_id, created: false, discovered: false };
    let id = existing?.item_id;
    if (!id) {
      const item = await createItem(
        client,
        { kind: "place", title: city.city, contextId: await personalContextId(client), metadata: { module: "voyages" } },
        actor,
      );
      id = item.id;
      await client.query(
        `INSERT INTO places (item_id, kind, city, region, country_code, latitude, longitude, source, external_key)
         VALUES ($1, 'city', $2, $3, $4, $5, $6, 'immich', $7)`,
        [id, city.city, city.region, city.countryCode, city.latitude, city.longitude, city.key],
      );
    }
    const { discovered } = await notePlaceVisit(client, id, city.firstDay, city.lastDay, actor);
    return { id, created: !existing, discovered };
  });
}

export type VisitedCountry = { code: string; firstVisitedOn: string; lastVisitedOn: string; places: number };

/** Pays visités (au moins un lieu avec une visite), du plus ancien au plus récent. */
export async function visitedCountries(db: Queryable): Promise<VisitedCountry[]> {
  return (
    await db.query<{ code: string; first: string; last: string; places: number }>(
      `SELECT p.country_code AS code, min(p.first_visited_on)::text AS first, max(p.last_visited_on)::text AS last, count(*)::int AS places
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE p.country_code IS NOT NULL AND p.first_visited_on IS NOT NULL AND i.archived_at IS NULL
        GROUP BY p.country_code
        ORDER BY min(p.first_visited_on), p.country_code`,
    )
  ).rows.map((r) => ({ code: r.code, firstVisitedOn: r.first, lastVisitedOn: r.last, places: r.places }));
}

/**
 * Pays où Alex était entre deux jours (bornes comprises) : « les pays de
 * l'année ». Un lieu ne garde que son premier et son dernier jour ; on
 * regarde donc aussi les photos des voyages et les étapes des voyages
 * commencés, pour qu'un lieu vu en 2023 puis en 2026 ne compte pas en 2024.
 */
export async function countriesVisitedBetween(db: Queryable, from: string, to: string): Promise<string[]> {
  return (
    await db.query<{ code: string }>(
      `SELECT code FROM (
         SELECT ph.country_code AS code FROM trip_photos ph JOIN items i ON i.id = ph.trip_id
          WHERE ph.country_code IS NOT NULL AND i.archived_at IS NULL AND ph.local_day BETWEEN $1::date AND $2::date
         UNION
         SELECT p.country_code FROM trip_stops s
           JOIN trips t ON t.item_id = s.trip_id JOIN items ti ON ti.id = t.item_id
           JOIN places p ON p.item_id = s.place_id JOIN items pi ON pi.id = p.item_id
          WHERE p.country_code IS NOT NULL AND ti.archived_at IS NULL AND pi.archived_at IS NULL
            AND coalesce(s.arrive_on, t.starts_on) <= $2::date AND coalesce(s.leave_on, t.ends_on) >= $1::date
            AND p.first_visited_on IS NOT NULL
         UNION
         SELECT p.country_code FROM places p JOIN items i ON i.id = p.item_id
          WHERE p.country_code IS NOT NULL AND i.archived_at IS NULL
            AND (p.first_visited_on BETWEEN $1::date AND $2::date OR p.last_visited_on BETWEEN $1::date AND $2::date)
       ) AS seen ORDER BY code`,
      [from, to],
    )
  ).rows.map((r) => r.code);
}
