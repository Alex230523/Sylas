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

export type TimelineEntry = { day: string; kind: TimelineKind; title: string; detail: string | null; href: string };

export type TimelineYear = { year: number; entries: TimelineEntry[] };

export const TIMELINE_KIND_LABELS: Record<TimelineKind, string> = {
  trip: "Voyage",
  ticket: "Billet",
  trophy: "Trophée",
  bucket: "Bucket list",
};

/** Ce qui s'est passé (rien d'à venir), regroupé par année. */
export async function lifeTimeline(db: Queryable, options: { year?: number } = {}, today = localDate()): Promise<TimelineYear[]> {
  const entries: TimelineEntry[] = [];
  for (const trip of await listTrips(db, today)) {
    if (!trip.startsOn || !trip.endsOn || trip.startsOn > today) continue;
    entries.push({
      day: trip.startsOn,
      kind: "trip",
      title: trip.title,
      detail: [formatDateRange(trip.startsOn, trip.endsOn), trip.countries.map(countryName).join(", ")].filter(Boolean).join(" · "),
      href: `/voyages/${trip.id}`,
    });
  }
  for (const ticket of await listTickets(db, { when: "passes" }, today)) {
    entries.push({
      day: ticket.startsOn,
      kind: "ticket",
      title: ticket.title,
      detail: [ticketLabel(ticket.category), ticket.venue, ticket.city].filter(Boolean).join(" · "),
      href: `/hall-of-fame/billets#billet-${ticket.id}`,
    });
  }
  for (const trophy of await listTrophies(db, {})) {
    if (trophy.earnedOn > today) continue;
    entries.push({
      day: trophy.earnedOn,
      kind: "trophy",
      title: trophy.title,
      detail: TROPHY_LABELS[trophy.category],
      href: `/hall-of-fame#trophee-${trophy.id}`,
    });
  }
  for (const line of await listBucket(db)) {
    if (!line.done || !line.doneOn) continue;
    entries.push({
      day: line.doneOn,
      kind: "bucket",
      title: line.title,
      detail: "Ligne de la bucket list cochée",
      href: "/hall-of-fame/bucket-list",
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
