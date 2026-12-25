import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import type { PlaceKind } from "./format";
import { visitedCountries, type PlacePresence, type VisitedCountry } from "./places";

/**
 * Données de la grande carte (ADR 0030) : un pin par lieu visité, et les
 * lieux prévus des voyages à venir (pins creux). Les fonds de carte eux-mêmes
 * sont servis depuis le NAS (map-files.ts) : aucune tuile ne part chez un tiers.
 *
 * Atlas (24/12/2026) : une épingle importée sans visite datée reste visible —
 * « à confirmer » tant qu'Alex n'a rien dit, « confirmé » quand il a dit y être
 * allé (sans date inventée), « souhait » sinon. `visited` reste réservé aux
 * visites datées : c'est lui qui nourrit la chronologie et les trophées.
 */
export type MapPinStatus = "visited" | "confirmed" | "planned" | "to_confirm" | "wishlist";

export const MAP_STATUS_LABELS: Record<MapPinStatus, string> = {
  visited: "visité",
  confirmed: "visité, sans date",
  planned: "prévu",
  to_confirm: "à confirmer",
  wishlist: "souhait",
};

/** Un pays où Alex est allé : au moins un lieu visité (daté) ou confirmé. */
export type AtlasCountry = { code: string; places: number; firstVisitedOn: string | null };

export type MapPin = {
  id: string;
  name: string;
  kind: PlaceKind;
  city: string | null;
  countryCode: string | null;
  latitude: number;
  longitude: number;
  firstVisitedOn: string | null;
  lastVisitedOn: string | null;
  visited: boolean;
  status: MapPinStatus;
  /** Favori d'Alex (fiche du lieu). */
  favorite?: boolean;
  trips: { id: string; title: string }[];
};

export type MapData = { pins: MapPin[]; countries: VisitedCountry[]; atlasCountries: AtlasCountry[] };

export async function mapData(db: Queryable, today = localDate()): Promise<MapData> {
  const rows = (
    await db.query<{
      item_id: string;
      title: string;
      kind: PlaceKind;
      city: string | null;
      country_code: string | null;
      latitude: number;
      longitude: number;
      first_visited_on: string | null;
      last_visited_on: string | null;
      presence: PlacePresence | null;
      favorite: boolean;
      trips: { id: string; title: string; starts_on: string | null; ends_on: string | null }[];
    }>(
      `SELECT p.item_id, i.title, p.kind, p.city, p.country_code, p.latitude, p.longitude,
              p.first_visited_on::text, p.last_visited_on::text, p.presence, p.favorite,
              coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('id', t.item_id, 'title', ti.title, 'starts_on', t.starts_on, 'ends_on', t.ends_on))
                          FROM trip_stops s JOIN trips t ON t.item_id = s.trip_id JOIN items ti ON ti.id = t.item_id
                         WHERE s.place_id = p.item_id AND ti.archived_at IS NULL), '[]'::jsonb) AS trips
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.latitude IS NOT NULL
        ORDER BY p.first_visited_on NULLS LAST, i.title, p.item_id`,
    )
  ).rows;
  const pins: MapPin[] = [];
  for (const r of rows) {
    const visited = r.first_visited_on !== null && r.first_visited_on <= today;
    // Un lieu jamais visité n'apparaît que s'il est prévu dans un voyage qui n'est pas fini.
    const planned = r.trips.some((t) => !t.ends_on || t.ends_on >= today);
    if (!visited && !planned && !r.presence) continue;
    const status: MapPinStatus = visited
      ? "visited"
      : r.presence === "confirmed"
        ? "confirmed"
        : planned
          ? "planned"
          : (r.presence ?? "planned");
    pins.push({
      id: r.item_id,
      name: r.title,
      kind: r.kind,
      city: r.city,
      countryCode: r.country_code,
      latitude: r.latitude,
      longitude: r.longitude,
      firstVisitedOn: r.first_visited_on,
      lastVisitedOn: r.last_visited_on,
      visited,
      status,
      favorite: r.favorite,
      trips: r.trips
        .sort((a, b) => (a.starts_on ?? "9999").localeCompare(b.starts_on ?? "9999"))
        .map((t) => ({ id: t.id, title: t.title })),
    });
  }
  const atlas = new Map<string, AtlasCountry>();
  for (const pin of pins) {
    if (!pin.countryCode || (pin.status !== "visited" && pin.status !== "confirmed")) continue;
    const country = atlas.get(pin.countryCode) ?? { code: pin.countryCode, places: 0, firstVisitedOn: null };
    country.places++;
    if (pin.visited && pin.firstVisitedOn && (!country.firstVisitedOn || pin.firstVisitedOn < country.firstVisitedOn))
      country.firstVisitedOn = pin.firstVisitedOn;
    atlas.set(pin.countryCode, country);
  }
  return { pins, countries: await visitedCountries(db), atlasCountries: [...atlas.values()].sort((a, b) => a.code.localeCompare(b.code)) };
}
