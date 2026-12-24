import type { Queryable } from "../../lib/db";
import type { PlaceKind } from "./format";
import type { AtlasFacts, AtlasPlace, AtlasTrip } from "./stats";

/**
 * Les faits de l'atlas, lus en deux requêtes : les lieux non retirés (avec la
 * distance au domicile que la source a indiquée, s'il y en a une) et les
 * voyages non retirés avec leurs étapes dans l'ordre. Les calculs sont dans
 * `stats.ts`, purs.
 */
export async function loadAtlasFacts(db: Queryable): Promise<AtlasFacts> {
  const places = (
    await db.query<{
      id: string;
      name: string;
      kind: PlaceKind;
      country_code: string | null;
      latitude: number | null;
      longitude: number | null;
      first_visited_on: string | null;
      last_visited_on: string | null;
      presence: AtlasPlace["presence"];
      distance: number | null;
    }>(
      `SELECT p.item_id::text AS id, i.title AS name, p.kind, p.country_code, p.latitude, p.longitude,
              p.first_visited_on::text, p.last_visited_on::text, p.presence,
              (SELECT (r.source_fields->>'distanceFromHomeM')::float8 FROM travel_import_refs r
                WHERE r.entity = 'place' AND r.entity_id = p.item_id AND r.source_fields->>'distanceFromHomeM' IS NOT NULL
                ORDER BY r.id DESC LIMIT 1) AS distance
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL
        ORDER BY i.title, p.item_id`,
    )
  ).rows.map((r): AtlasPlace => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    countryCode: r.country_code,
    latitude: r.latitude,
    longitude: r.longitude,
    firstVisitedOn: r.first_visited_on,
    lastVisitedOn: r.last_visited_on,
    presence: r.presence,
    distanceFromHomeM: r.distance,
  }));
  const trips = (
    await db.query<{
      id: string;
      title: string;
      starts_on: string | null;
      ends_on: string | null;
      stops: { placeId: string; arriveOn: string | null; leaveOn: string | null }[];
    }>(
      `SELECT t.item_id::text AS id, i.title, t.starts_on::text, t.ends_on::text,
              coalesce((SELECT jsonb_agg(jsonb_build_object('placeId', s.place_id, 'arriveOn', s.arrive_on, 'leaveOn', s.leave_on)
                                         ORDER BY s.position, s.arrive_on NULLS LAST, s.id)
                          FROM trip_stops s JOIN items pi ON pi.id = s.place_id
                         WHERE s.trip_id = t.item_id AND pi.archived_at IS NULL), '[]'::jsonb) AS stops
         FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL
        ORDER BY t.starts_on NULLS LAST, i.title, t.item_id`,
    )
  ).rows.map((r): AtlasTrip => ({ id: r.id, title: r.title, startsOn: r.starts_on, endsOn: r.ends_on, stops: r.stops }));
  return { places, trips };
}
