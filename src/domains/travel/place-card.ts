import { z } from "zod";
import type { Queryable } from "../../lib/db";
import { daysBetween } from "../../lib/time";
import { haversineKm } from "./geo";
import { getPlace, type Place } from "./places";

/**
 * Fiche d'une destination (atlas) : depuis une épingle, retrouver ses visites,
 * les voyages qui la nomment, sa provenance et les lieux proches. Lecture
 * seule ; les personnes associées viennent du réseau (`network.ts`), lu par
 * la page seulement si le module Contacts est allumé.
 */
export type PlaceVisit = { tripId: string; tripTitle: string; arriveOn: string | null; leaveOn: string | null; nights: number | null };
export type PlaceProvenance = {
  /** Jour de l'import qui a apporté ce lieu (Pin Traveler). */
  importedOn: string;
  file: string | null;
  line: number | null;
  /** Les libellés tels que la source les donne : jamais réécrits. */
  name: string | null;
  alias: string | null;
  parent: string | null;
  description: string | null;
  localCountry: string | null;
  stateLong: string | null;
  visits: number | null;
  distanceFromHomeM: number | null;
};
export type PlaceCard = {
  place: Place;
  visits: PlaceVisit[];
  /** Somme des nuits des étapes datées : jamais l'intervalle entre la première et la dernière visite. */
  nights: number;
  mentionedIn: { id: string; title: string }[];
  provenance: PlaceProvenance | null;
  nearby: { id: string; name: string; km: number }[];
  /** Autres lieux exactement à la même position (repères superposés). */
  superposed: { id: string; name: string }[];
};

export const NEARBY_KM = 25;

export async function placeCard(db: Queryable, id: string, today: string): Promise<PlaceCard | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const place = await getPlace(db, id);
  if (!place) return null;
  const visits = (
    await db.query<{ trip_id: string; title: string; arrive_on: string | null; leave_on: string | null }>(
      `SELECT t.item_id::text AS trip_id, ti.title, coalesce(s.arrive_on, t.starts_on)::text AS arrive_on, coalesce(s.leave_on, t.ends_on)::text AS leave_on
         FROM trip_stops s JOIN trips t ON t.item_id = s.trip_id JOIN items ti ON ti.id = t.item_id
        WHERE s.place_id = $1 AND ti.archived_at IS NULL
        ORDER BY coalesce(s.arrive_on, t.starts_on) NULLS LAST, s.position`,
      [id],
    )
  ).rows.map((r): PlaceVisit => ({
    tripId: r.trip_id,
    tripTitle: r.title,
    arriveOn: r.arrive_on,
    leaveOn: r.leave_on,
    nights:
      r.arrive_on && r.leave_on && r.arrive_on <= today
        ? Math.max(0, daysBetween(r.arrive_on, r.leave_on > today ? today : r.leave_on))
        : null,
  }));
  const mentionedIn = (
    await db.query<{ id: string; title: string }>(
      `SELECT i.id::text AS id, i.title FROM item_links l JOIN items i ON i.id = l.from_item_id JOIN trips t ON t.item_id = i.id
        WHERE l.to_item_id = $1 AND l.relation = 'mentions' AND i.archived_at IS NULL ORDER BY t.starts_on NULLS LAST, i.title`,
      [id],
    )
  ).rows;
  const ref = (
    await db.query<{ imported_on: string; line: number | null; fields: Record<string, string | number | null> }>(
      `SELECT to_char(b.created_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS imported_on, r.line, r.source_fields AS fields
         FROM travel_import_refs r JOIN travel_import_batches b ON b.id = r.batch_id
        WHERE r.entity = 'place' AND r.entity_id = $1 AND r.source_fields ? 'iso'
        ORDER BY r.id DESC LIMIT 1`,
      [id],
    )
  ).rows[0];
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  const count = (value: unknown) => (typeof value === "number" ? value : null);
  const others =
    place.latitude === null || place.longitude === null
      ? []
      : (
          await db.query<{ id: string; name: string; latitude: number; longitude: number }>(
            `SELECT p.item_id::text AS id, i.title AS name, p.latitude, p.longitude FROM places p JOIN items i ON i.id = p.item_id
              WHERE i.archived_at IS NULL AND p.item_id <> $1 AND p.latitude BETWEEN $2::float8 - 0.5 AND $2::float8 + 0.5 AND p.longitude BETWEEN $3::float8 - 1 AND $3::float8 + 1`,
            [id, place.latitude, place.longitude],
          )
        ).rows.map((o) => ({ id: o.id, name: o.name, km: haversineKm({ latitude: place.latitude!, longitude: place.longitude! }, o) }));
  return {
    place,
    visits,
    nights: visits.reduce((n, v) => n + (v.nights ?? 0), 0),
    mentionedIn,
    provenance: ref
      ? {
          importedOn: ref.imported_on,
          file: text(ref.fields.file),
          line: ref.line,
          name: text(ref.fields.name),
          alias: text(ref.fields.alias),
          parent: text(ref.fields.parent),
          description: text(ref.fields.description),
          localCountry: text(ref.fields.localCountry),
          stateLong: text(ref.fields.stateLong),
          visits: count(ref.fields.visits),
          distanceFromHomeM: count(ref.fields.distanceFromHomeM),
        }
      : null,
    superposed: others.filter((o) => o.km < 0.005).map(({ id: otherId, name }) => ({ id: otherId, name })),
    nearby: others
      .filter((o) => o.km >= 0.005 && o.km <= NEARBY_KM)
      .sort((a, b) => a.km - b.km)
      .slice(0, 10)
      .map((o) => ({ ...o, km: Math.round(o.km * 10) / 10 })),
  };
}
