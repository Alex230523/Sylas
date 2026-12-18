import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { localDate } from "../../lib/time";
import { parseCsv } from "../sport/strava-archive";
import { countryCodeFromName, normalizeCountryName } from "./countries";
import { haversineKm, roundCoordinate, type Point } from "./geo";
import { notePlaceVisit, personalContextId } from "./places";

/**
 * Trajets Uber et Bolt (lot 20, exports RGPD) : Alex dépose l'historique de
 * ses courses (Uber : `Rider/trips_data.csv` ; Bolt : le fichier des courses,
 * CSV ou JSON) dans Réglages › Exports. Il n'en veut que les VILLES, sur la
 * grande carte des Voyages (17/12) : ni montants (déjà dans Actual Budget),
 * ni adresses, ni horaires ne sont gardés.
 *
 * Pas de doublon avec les photos d'Immich ou une saisie : une ville déjà sur
 * la carte (même pays, même nom ou à moins de 25 km) reçoit seulement les
 * jours de visite ; sinon un lieu « trajets » est créé, retrouvé ensuite par
 * sa clé. Un lieu qu'Alex a retiré ne revient pas.
 */
export const SAME_CITY_KM = 25;

export type RideCity = {
  key: string;
  city: string;
  countryCode: string;
  point: Point | null;
  firstDay: string;
  lastDay: string;
  rides: number;
};

export type RideParse = { cities: RideCity[]; rows: number; rides: number; cancelled: number; unplaced: number };

type Fields = Map<string, string>;

const norm = (key: string) =>
  key
    .trim()
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[_.\-]+/g, " ")
    .replace(/\s+/g, " ");

/** Les lignes d'un CSV ou les objets d'un JSON, en clés normalisées (« dropoff_lat » → « dropoff lat »). */
export function rideRecords(text: string): Fields[] {
  const source = text.replace(/^\uFEFF/, "").trim();
  if (source.startsWith("[") || source.startsWith("{")) {
    let data: unknown;
    try {
      data = JSON.parse(source);
    } catch {
      throw new AppError("INVALID_INPUT", "fichier JSON illisible");
    }
    return (firstObjectArray(data, 0) ?? []).map((o) => flatten(o));
  }
  const rows = parseCsv(source);
  const header = (rows[0] ?? []).map(norm);
  return rows.slice(1).map((row) => new Map(header.map((h, i) => [h, (row[i] ?? "").trim()])));
}

function firstObjectArray(value: unknown, depth: number): Record<string, unknown>[] | null {
  if (depth > 4 || value === null || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    if (value.length && value.every((v) => v !== null && typeof v === "object" && !Array.isArray(v)))
      return value as Record<string, unknown>[];
    for (const v of value) {
      const found = firstObjectArray(v, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const v of Object.values(value)) {
    const found = firstObjectArray(v, depth + 1);
    if (found) return found;
  }
  return null;
}

function flatten(object: Record<string, unknown>, prefix = "", out: Fields = new Map()): Fields {
  for (const [k, v] of Object.entries(object)) {
    const key = norm(prefix ? `${prefix} ${k}` : k);
    if (v !== null && typeof v === "object" && !Array.isArray(v) && prefix.split(" ").length < 3)
      flatten(v as Record<string, unknown>, key, out);
    else if (v !== null && v !== undefined && typeof v !== "object") out.set(key, String(v).trim());
  }
  return out;
}

const ALIASES = {
  status: ["trip or order status", "status", "state", "order state", "ride status", "order status"],
  product: ["product type", "product", "category", "vehicle type"],
  date: [
    "begin trip time",
    "request time",
    "dropoff time",
    "start time",
    "started at",
    "pickup time",
    "order created",
    "created",
    "created at",
    "created date",
    "date",
    "time",
  ],
  city: ["city", "city name", "ville", "pickup city", "destination city"],
  country: ["country", "country name", "country code", "pays"],
  lat: ["dropoff lat", "dropoff latitude", "destination lat", "destination latitude", "end lat", "finish lat", "lat", "latitude"],
  lng: [
    "dropoff lng",
    "dropoff lon",
    "dropoff longitude",
    "destination lng",
    "destination lon",
    "destination longitude",
    "end lng",
    "finish lng",
    "lng",
    "lon",
    "longitude",
  ],
  address: ["dropoff address", "destination address", "destination", "end address", "finish address", "address"],
} as const;

function pick(record: Fields, names: readonly string[]): string {
  for (const n of names) {
    const v = record.get(n);
    if (v) return v;
  }
  return "";
}

/** « 2023-05-12 18:22:31 +0000 UTC », « 2023-05-12T18:22:31Z », un horodatage en secondes ou millisecondes → jour à Bruxelles. */
export function rideDay(value: string): string | null {
  const v = value.trim();
  if (/^\d{10}(\d{3})?$/.test(v)) return localDate(new Date(Number(v) * (v.length === 10 ? 1000 : 1)));
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?))?\s*(Z|[+-]\d{2}:?\d{2})?/.exec(v);
  if (!m) return null;
  if (!m[2]) return m[1]!;
  let zone = m[3] ?? "Z";
  if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const at = new Date(`${m[1]}T${m[2]}${zone}`);
  return Number.isNaN(at.getTime()) ? m[1]! : localDate(at);
}

/** Le pays d'une adresse : son dernier morceau (« …, 1000 Bruxelles, Belgique »). */
export function countryOfAddress(address: string): string | null {
  const parts = address
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return countryCodeFromName(parts[parts.length - 1] ?? null);
}

/** La ville d'une adresse, quand l'export n'a pas de colonne « ville » : « …, 1000 Bruxelles, Belgique » → « Bruxelles ». */
export function cityOfAddress(address: string): string | null {
  const parts = address
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const city = parts[parts.length - 2]!.replace(/\b[A-Z]{0,2}-?\d{4,5}(?:\s?[A-Z]{2})?\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return /\p{L}/u.test(city) && !/\d/.test(city) ? city : null;
}

const coordinate = (value: string, max: number): number | null => {
  const n = Number(value.replace(",", "."));
  return value && Number.isFinite(n) && Math.abs(n) <= max && n !== 0 ? n : null;
};

/** Regroupe les courses terminées par ville. Pur. */
export function parseRides(text: string): RideParse {
  const records = rideRecords(text);
  if (!records.length) throw new AppError("INVALID_INPUT", "aucune course dans ce fichier");
  const sample = records[0]!;
  if (![...ALIASES.date].some((k) => sample.has(k)) || ![...ALIASES.city, ...ALIASES.address, ...ALIASES.lat].some((k) => sample.has(k))) {
    throw new AppError("INVALID_INPUT", "ce n'est pas un historique de courses Uber ou Bolt (date et ville ou adresse attendues)");
  }
  type Acc = RideCity & { lat: number; lng: number; located: number };
  const byKey = new Map<string, Acc>();
  let rows = 0;
  let rides = 0;
  let cancelled = 0;
  let unplaced = 0;
  for (const r of records) {
    if ([...r.values()].every((v) => !v)) continue;
    rows++;
    if (
      /cancel|unfulfil|fail|reject|expired|annul/i.test(pick(r, ALIASES.status)) ||
      /eats|food|delivery|courier/i.test(pick(r, ALIASES.product))
    ) {
      cancelled++;
      continue;
    }
    const day = rideDay(pick(r, ALIASES.date));
    const address = pick(r, ALIASES.address);
    const countryCode = countryCodeFromName(pick(r, ALIASES.country)) ?? (address ? countryOfAddress(address) : null);
    const city = (pick(r, ALIASES.city) || (address ? (cityOfAddress(address) ?? "") : "")).replace(/\s+/g, " ").slice(0, 160);
    if (!day || !countryCode || !city) {
      unplaced++;
      continue;
    }
    rides++;
    const lat = coordinate(pick(r, ALIASES.lat), 90);
    const lng = coordinate(pick(r, ALIASES.lng), 180);
    const key = `rides|${countryCode}|${normalizeCountryName(city)}`.slice(0, 400);
    const acc = byKey.get(key) ?? {
      key,
      city,
      countryCode,
      point: null,
      firstDay: day,
      lastDay: day,
      rides: 0,
      lat: 0,
      lng: 0,
      located: 0,
    };
    acc.rides++;
    if (day < acc.firstDay) acc.firstDay = day;
    if (day > acc.lastDay) acc.lastDay = day;
    if (lat !== null && lng !== null) {
      acc.lat += lat;
      acc.lng += lng;
      acc.located++;
    }
    byKey.set(key, acc);
  }
  const cities = [...byKey.values()].map(({ lat, lng, located, ...c }) => ({
    ...c,
    point: located ? { latitude: roundCoordinate(lat / located), longitude: roundCoordinate(lng / located) } : null,
  }));
  return { cities, rows, rides, cancelled, unplaced };
}

export type RideImportReport = { rides: number; cities: number; newPlaces: number; cancelled: number; unplaced: number };

type KnownPlace = {
  item_id: string;
  archived: boolean;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  external_key: string | null;
};

/** La ville déjà sur la carte : sa propre clé, sinon le même nom ou un lieu à moins de 25 km dans le même pays. */
function sameCity(city: RideCity, places: KnownPlace[]): KnownPlace | null {
  const own = places.find((p) => p.external_key === city.key);
  if (own) return own;
  const name = normalizeCountryName(city.city);
  const byName = places.find((p) => p.city && normalizeCountryName(p.city) === name);
  if (byName) return byName;
  if (!city.point) return null;
  let best: { place: KnownPlace; km: number } | null = null;
  for (const p of places) {
    if (p.latitude === null || p.longitude === null) continue;
    const km = haversineKm(city.point, { latitude: p.latitude, longitude: p.longitude });
    if (km <= SAME_CITY_KM && (!best || km < best.km)) best = { place: p, km };
  }
  return best?.place ?? null;
}

export async function importRides(db: Queryable, text: string, actor: Actor): Promise<RideImportReport> {
  const parsed = parseRides(text);
  return withTransaction(db, async (client) => {
    let newPlaces = 0;
    for (const city of parsed.cities) {
      const places = (
        await client.query<KnownPlace>(
          `SELECT p.item_id, i.archived_at IS NOT NULL AS archived, p.city, p.latitude, p.longitude, p.external_key
             FROM places p JOIN items i ON i.id = p.item_id
            WHERE p.country_code = $1 AND (p.kind = 'city' OR p.external_key = $2)`,
          [city.countryCode, city.key],
        )
      ).rows;
      const known = sameCity(city, places);
      // Un lieu retiré par Alex ne revient pas tout seul, ni sous un autre nom.
      if (known?.archived) continue;
      let id = known?.item_id;
      if (!id) {
        const item = await createItem(
          client,
          { kind: "place", title: city.city, contextId: await personalContextId(client), metadata: { module: "voyages" } },
          actor,
        );
        id = item.id;
        await client.query(
          `INSERT INTO places (item_id, kind, city, country_code, latitude, longitude, source, external_key)
           VALUES ($1, 'city', $2, $3, $4, $5, 'rides', $6)`,
          [id, city.city, city.countryCode, city.point?.latitude ?? null, city.point?.longitude ?? null, city.key],
        );
        newPlaces++;
      }
      await notePlaceVisit(client, id, city.firstDay, city.lastDay, actor);
    }
    const report = {
      rides: parsed.rides,
      cities: parsed.cities.length,
      newPlaces,
      cancelled: parsed.cancelled,
      unplaced: parsed.unplaced,
    };
    // Des comptes, jamais une ville ni une adresse.
    await emitEvent(client, { type: "travel.rides_imported", actor, payload: { rides: report.rides, cities: report.cities, newPlaces } });
    return report;
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n <= 1 ? one : many}`;

export function ridesReportText(r: RideImportReport): string {
  const parts = [
    `${plural(r.rides, "course", "courses")} dans ${plural(r.cities, "ville", "villes")}, dont ${plural(r.newPlaces, "nouvelle sur la carte", "nouvelles sur la carte")}`,
  ];
  if (r.cancelled) parts.push(plural(r.cancelled, "annulée ou livraison ignorée", "annulées ou livraisons ignorées"));
  if (r.unplaced) parts.push(plural(r.unplaced, "sans ville ni pays reconnus", "sans ville ni pays reconnus"));
  return `${parts.join(" ; ")}.`;
}
