import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { countryName } from "../travel/countries";
import { formatDateRange } from "../travel/format";
import { listTrips } from "../travel/trips";
import { listBucket } from "./bucket";
import { ticketLabel, TROPHY_LABELS } from "./format";
import { listTickets } from "./tickets";
import { listTrophies } from "./trophies";

/**
 * Frise de vie (ADR 0031) : voyages, billets, trophées et lignes de la bucket
 * list cochées, par année, du plus récent au plus ancien. Rien n'est recopié :
 * la frise se compose à chaque lecture depuis les modules.
 */
export type TimelineKind = "trip" | "ticket" | "trophy" | "bucket";

export type TimelineEntry = {
  /** L'élément d'origine (voyage, billet, trophée, ligne de la bucket list). */
  id: string;
  day: string;
  kind: TimelineKind;
  title: string;
  detail: string | null;
  /** La fiche précise : l'ancre du trophée, du billet ou de la ligne, ou les photos du voyage. */
  href: string;
  /**
   * Plan unique 17 : la photo du souvenir (Immich), quand SYLAS en connaît une — la couverture du
   * voyage, ou pour un trophée « nouveau pays » celle d'un voyage passé par ce lieu. Rien sinon.
   */
  photo: string | null;
};

export type TimelineYear = { year: number; entries: TimelineEntry[] };

export const TIMELINE_KIND_LABELS: Record<TimelineKind, string> = {
  trip: "Voyage",
  ticket: "Billet",
  trophy: "Trophée",
  bucket: "Bucket list",
};

/**
 * Les couvertures de voyage qui illustrent un trophée : le voyage lui-même, ou le premier voyage
 * passé par le lieu du trophée (« Nouveau pays : Japon » prend une photo du Japon).
 */
async function trophyCovers(db: Queryable): Promise<Map<string, string>> {
  const rows = await db.query<{ trophy_id: string; cover: string }>(
    `SELECT DISTINCT ON (t.item_id) t.item_id AS trophy_id, tr.cover_asset_id AS cover
       FROM trophies t
       JOIN trips tr ON tr.item_id = t.source_item_id
                     OR tr.item_id IN (SELECT s.trip_id FROM trip_stops s WHERE s.place_id = t.source_item_id)
       JOIN items i ON i.id = tr.item_id
      WHERE tr.cover_asset_id IS NOT NULL AND i.archived_at IS NULL
      ORDER BY t.item_id, (tr.item_id = t.source_item_id) DESC, tr.starts_on NULLS LAST`,
  );
  return new Map(rows.rows.map((r) => [r.trophy_id, r.cover]));
}

/**
 * Ce qui s'est passé (rien d'à venir), regroupé par année. Sans `trips` (module Voyages coupé), ni
 * les voyages ni leurs photos n'y entrent.
 */
export async function lifeTimeline(
  db: Queryable,
  options: { year?: number; trips?: boolean } = {},
  today = localDate(),
): Promise<TimelineYear[]> {
  const entries: TimelineEntry[] = [];
  const withTrips = options.trips ?? true;
  for (const trip of withTrips ? await listTrips(db, today) : []) {
    if (!trip.startsOn || !trip.endsOn || trip.startsOn > today) continue;
    entries.push({
      id: trip.id,
      day: trip.startsOn,
      kind: "trip",
      title: trip.title,
      detail: [
        formatDateRange(trip.startsOn, trip.endsOn),
        trip.countries.map(countryName).join(", "),
        trip.photos > 0 ? `${trip.photos} photo${trip.photos > 1 ? "s" : ""}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      // L'album quand il y a des photos (lues par la route gardée des voyages), sinon la fiche.
      href: trip.photos > 0 ? `/voyages/${trip.id}#photos` : `/voyages/${trip.id}`,
      photo: trip.coverAssetId,
    });
  }
  for (const ticket of await listTickets(db, { when: "passes" }, today)) {
    entries.push({
      id: ticket.id,
      day: ticket.startsOn,
      kind: "ticket",
      title: ticket.title,
      detail: [ticketLabel(ticket.category), ticket.venue, ticket.city].filter(Boolean).join(" · "),
      href: `/hall-of-fame/billets#billet-${ticket.id}`,
      photo: null,
    });
  }
  const covers = withTrips ? await trophyCovers(db) : new Map<string, string>();
  for (const trophy of await listTrophies(db, {})) {
    if (trophy.earnedOn > today) continue;
    entries.push({
      id: trophy.id,
      day: trophy.earnedOn,
      kind: "trophy",
      title: trophy.title,
      detail: TROPHY_LABELS[trophy.category],
      href: `/hall-of-fame#trophee-${trophy.id}`,
      photo: covers.get(trophy.id) ?? null,
    });
  }
  for (const line of await listBucket(db)) {
    if (!line.done || !line.doneOn) continue;
    entries.push({
      id: line.id,
      day: line.doneOn,
      kind: "bucket",
      title: line.title,
      detail: "Ligne de la bucket list cochée",
      href: `/hall-of-fame/bucket-list#ligne-${line.id}`,
      photo: null,
    });
  }
  const years = new Map<number, TimelineEntry[]>();
  for (const entry of entries) {
    const year = Number(entry.day.slice(0, 4));
    if (options.year && year !== options.year) continue;
    years.set(year, [...(years.get(year) ?? []), entry]);
  }
  return [...years.entries()]
    .sort(([a], [b]) => b - a)
    .map(([year, list]) => ({ year, entries: list.sort((a, b) => b.day.localeCompare(a.day) || a.kind.localeCompare(b.kind)) }));
}
