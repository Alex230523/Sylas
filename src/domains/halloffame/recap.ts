import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { workoutFacts } from "../sport/workouts";
import { nightsBetween } from "../travel/format";
import { countriesVisitedBetween, visitedCountries } from "../travel/places";
import { listTrips } from "../travel/trips";
import { bucketDoneBetween } from "./bucket";
import { booksReadBetween } from "../inventory/books";
import { filmsFinishedBetween } from "../streameo/watch";
import { defaultFrameText, type RecapStats } from "./format";
import { ticketCountsBetween } from "./tickets";
import { countTrophiesBetween } from "./trophies";

/**
 * Chiffres d'une année (récap du 31 décembre, objectifs de l'année) et texte
 * du cadre hexagonal (ADR 0031). Tout se CALCULE depuis les autres modules :
 * le récap gardé en base est une photo, recalculable à tout moment.
 */
export async function yearStats(db: Queryable, year: number, today = localDate()): Promise<RecapStats> {
  const from = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  // L'année en cours s'arrête à aujourd'hui : un voyage prévu en août ne compte pas en mars.
  const to = yearEnd < today ? yearEnd : today;
  if (to < from) {
    return {
      year,
      countries: [],
      newCountries: [],
      trips: 0,
      travelNights: 0,
      tickets: {},
      sportSessions: 0,
      sportKm: 0,
      trophies: 0,
      bucketDone: 0,
      booksRead: 0,
      filmsWatched: 0,
    };
  }
  const countries = await countriesVisitedBetween(db, from, to);
  const newCountries = (await visitedCountries(db)).filter((c) => c.firstVisitedOn >= from && c.firstVisitedOn <= to).map((c) => c.code);
  const trips = (await listTrips(db, today, { from, to })).filter((t) => t.startsOn && t.endsOn && t.startsOn <= to);
  let travelNights = 0;
  for (const trip of trips) {
    const start = trip.startsOn! < from ? from : trip.startsOn!;
    const end = trip.endsOn! > to ? to : trip.endsOn!;
    travelNights += nightsBetween(start, end);
  }
  const facts = await workoutFacts(db, { from, to });
  return {
    year,
    countries,
    newCountries,
    trips: trips.filter((t) => t.startsOn! >= from).length,
    travelNights,
    tickets: await ticketCountsBetween(db, from, to),
    sportSessions: facts.length,
    sportKm: Math.round(facts.reduce((sum, f) => sum + (f.distanceM ?? 0), 0) / 100) / 10,
    trophies: await countTrophiesBetween(db, from, to),
    bucketDone: await bucketDoneBetween(db, from, to),
    // Lot 8 : les livres finis dans l'année (Inventaire).
    booksRead: await booksReadBetween(db, from, to),
    // Lot 9 : les films finis dans l'année (Streameo).
    filmsWatched: await filmsFinishedBetween(db, from, to),
  };
}

export type YearRecap = {
  year: number;
  stats: RecapStats;
  frameText: string | null;
  frameSource: "claude" | "sylas" | "alex" | null;
  computedAt: Date;
  updatedAt: Date;
};

type RecapRow = {
  year: number;
  stats: RecapStats;
  frame_text: string | null;
  frame_source: YearRecap["frameSource"];
  computed_at: Date;
  updated_at: Date;
};

const toRecap = (r: RecapRow): YearRecap => ({
  year: r.year,
  stats: r.stats,
  frameText: r.frame_text,
  frameSource: r.frame_source,
  computedAt: r.computed_at,
  updatedAt: r.updated_at,
});

export async function getYearRecap(db: Queryable, year: number): Promise<YearRecap | null> {
  const row = (
    await db.query<RecapRow>(`SELECT year, stats, frame_text, frame_source, computed_at, updated_at FROM year_recaps WHERE year = $1`, [
      year,
    ])
  ).rows[0];
  return row ? toRecap(row) : null;
}

export async function listRecaps(db: Queryable): Promise<YearRecap[]> {
  return (
    await db.query<RecapRow>(`SELECT year, stats, frame_text, frame_source, computed_at, updated_at FROM year_recaps ORDER BY year DESC`)
  ).rows.map(toRecap);
}

export const frameTextSchema = z.string().trim().min(1).max(400);

/**
 * Garde le récap d'une année (chiffres recalculés). Le texte du cadre écrit
 * par Alex n'est jamais remplacé ; sinon il prend `frame` (Claude) ou, à
 * défaut, celui que SYLAS compose avec les chiffres.
 */
export async function saveYearRecap(
  db: Queryable,
  year: number,
  stats: RecapStats,
  frame: { text: string; source: "claude" | "sylas" } | null,
  actor: Actor,
): Promise<YearRecap> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new AppError("INVALID_INPUT", "année invalide");
  const proposed = frame
    ? { text: frameTextSchema.parse(frame.text), source: frame.source }
    : { text: defaultFrameText(stats), source: "sylas" as const };
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<RecapRow>(
        `INSERT INTO year_recaps (year, stats, frame_text, frame_source) VALUES ($1, $2, $3, $4)
         ON CONFLICT (year) DO UPDATE SET stats = EXCLUDED.stats, computed_at = now(),
           frame_text = CASE WHEN year_recaps.frame_source = 'alex' THEN year_recaps.frame_text ELSE EXCLUDED.frame_text END,
           frame_source = CASE WHEN year_recaps.frame_source = 'alex' THEN year_recaps.frame_source ELSE EXCLUDED.frame_source END
         RETURNING year, stats, frame_text, frame_source, computed_at, updated_at`,
        [year, JSON.stringify(stats), proposed.text, proposed.source],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "hof.recap_computed", actor, payload: { year } });
    return toRecap(row);
  });
}

/** Texte du cadre réécrit par Alex (vide : SYLAS remet le sien au prochain calcul). */
export async function saveFrameText(db: Queryable, year: number, text: string | null, actor: Actor): Promise<void> {
  const value = text?.trim() ? frameTextSchema.parse(text) : null;
  await withTransaction(db, async (client) => {
    const current = await getYearRecap(client, year);
    if (!current) throw new AppError("NOT_FOUND", "récap introuvable : calcule l'année d'abord");
    const next = value ? { text: value, source: "alex" as const } : { text: defaultFrameText(current.stats), source: "sylas" as const };
    await client.query(`UPDATE year_recaps SET frame_text = $2, frame_source = $3 WHERE year = $1`, [year, next.text, next.source]);
    await emitEvent(client, { type: "hof.recap_computed", actor, payload: { year } });
  });
}
