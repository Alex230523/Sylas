import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { MAX_YEAR, MIN_YEAR } from "../../lib/time";
import { tripSpending } from "./trips";
import { REVIEW_SEQUENCES, type CoverCandidate, type ReviewCustomization, type TripMoney } from "./year-review";

/**
 * Ce que SYLAS garde du bilan d'une année : seulement les choix d'Alex (ordre
 * des séquences, séquences masquées, titre, conclusion). Le contenu se
 * recalcule à chaque lecture ; ces choix survivent donc à un recalcul.
 */
const sequence = z.enum(REVIEW_SEQUENCES);
export const yearSchema = z.number().int().min(MIN_YEAR).max(MAX_YEAR);
export const reviewCustomizationSchema = z.object({
  order: z.array(sequence).max(REVIEW_SEQUENCES.length).default([]),
  hidden: z.array(sequence).max(REVIEW_SEQUENCES.length).default([]),
  title: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
  conclusion: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
  /** Couverture : un voyage choisi, ou aucune. Les deux absents : le choix déjà gardé ne bouge pas. */
  coverTripId: z.uuid().nullish(),
  coverHidden: z.boolean().optional(),
});

export async function getReviewCustomization(db: Queryable, year: number): Promise<ReviewCustomization | null> {
  const row = (
    await db.query<{
      sequence_order: string[];
      hidden: string[];
      title: string | null;
      conclusion: string | null;
      cover_trip_id: string | null;
      cover_hidden: boolean;
    }>(`SELECT sequence_order, hidden, title, conclusion, cover_trip_id::text, cover_hidden FROM travel_year_reviews WHERE year = $1`, [
      year,
    ])
  ).rows[0];
  return row
    ? {
        order: row.sequence_order,
        hidden: row.hidden,
        title: row.title,
        conclusion: row.conclusion,
        coverTripId: row.cover_trip_id,
        coverHidden: row.cover_hidden,
      }
    : null;
}

export async function saveReviewCustomization(
  db: Queryable,
  year: number,
  input: z.input<typeof reviewCustomizationSchema>,
  actor: Actor,
): Promise<void> {
  const y = yearSchema.parse(year);
  const data = reviewCustomizationSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO travel_year_reviews (year, sequence_order, hidden, title, conclusion, cover_trip_id, cover_hidden)
       VALUES ($1, $2, $3, $4, $5, (SELECT t.item_id FROM trips t WHERE t.item_id = $6), $7)
       ON CONFLICT (year) DO UPDATE SET sequence_order = EXCLUDED.sequence_order, hidden = EXCLUDED.hidden,
                                       title = EXCLUDED.title, conclusion = EXCLUDED.conclusion,
                                       cover_trip_id = CASE WHEN $8 THEN travel_year_reviews.cover_trip_id ELSE EXCLUDED.cover_trip_id END,
                                       cover_hidden = CASE WHEN $8 THEN travel_year_reviews.cover_hidden ELSE EXCLUDED.cover_hidden END`,
      // Un voyage inconnu ne casse pas l'enregistrement : le choix redevient automatique.
      // $8 : le formulaire n'a rien dit de la couverture (Immich pas branché ce jour-là) — on garde le choix.
      [
        y,
        data.order,
        data.hidden,
        data.title,
        data.conclusion,
        data.coverTripId ?? null,
        data.coverHidden ?? false,
        data.coverTripId === undefined && data.coverHidden === undefined,
      ],
    );
    await emitEvent(client, { type: "travel.year_review_saved", actor, payload: { year: y } });
  });
}

/** Photos lues dans Immich, par voyage (zéro ligne si Immich n'est pas branché). */
export async function tripPhotoCounts(db: Queryable): Promise<Record<string, { total: number; favorites: number }>> {
  const rows = await db.query<{ trip_id: string; total: number; favorites: number }>(
    `SELECT trip_id::text, count(*)::int AS total, count(*) FILTER (WHERE favorite)::int AS favorites FROM trip_photos GROUP BY trip_id`,
  );
  return Object.fromEntries(rows.rows.map((r) => [r.trip_id, { total: r.total, favorites: r.favorites }]));
}

/**
 * Les voyages de l'année qui ont une photo de couverture, avec de quoi choisir la meilleure (nombres de photos et
 * de favorites, durée). Mêmes voyages que le reste du bilan : datés, commencés, touchant l'année.
 * Rien n'est lu d'Immich ici : la photo elle-même est servie par la route privée des photos de voyage.
 */
export async function yearCoverCandidates(db: Queryable, year: number, today: string): Promise<CoverCandidate[]> {
  const rows = await db.query<{
    id: string;
    title: string;
    asset: string;
    starts_on: string;
    days: number;
    photos: number;
    favorites: number;
  }>(
    `SELECT t.item_id::text AS id, i.title, t.cover_asset_id AS asset, t.starts_on::text, (t.ends_on - t.starts_on + 1)::int AS days,
            (SELECT count(*)::int FROM trip_photos p WHERE p.trip_id = t.item_id) AS photos,
            (SELECT count(*)::int FROM trip_photos p WHERE p.trip_id = t.item_id AND p.favorite) AS favorites
       FROM trips t JOIN items i ON i.id = t.item_id
      WHERE i.archived_at IS NULL AND t.cover_asset_id IS NOT NULL
        AND t.starts_on <= $2::date AND t.starts_on <= $3::date AND t.ends_on >= $1::date
      ORDER BY t.starts_on, i.title, t.item_id`,
    [`${year}-01-01`, `${year}-12-31`, today],
  );
  return rows.rows.map((r) => ({
    tripId: r.id,
    title: r.title,
    assetId: r.asset,
    startsOn: r.starts_on,
    days: r.days,
    photos: r.photos,
    favorites: r.favorites,
  }));
}

/** Dépensé et prévu pour les voyages datés qui touchent l'année. `null` si le module Finances est éteint. */
export async function yearTripMoney(db: Queryable, year: number, today: string): Promise<TripMoney[] | null> {
  if (!(await isModuleEnabled(db, "finances"))) return null;
  const trips = (
    await db.query<{ id: string; title: string; budget_cents: string | null; currency: string; fx_rate: string | null }>(
      `SELECT t.item_id::text AS id, i.title, t.budget_cents::text, t.currency, t.fx_rate::text FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL AND t.starts_on <= $2::date AND t.starts_on <= $3::date AND t.ends_on >= $1::date
        ORDER BY t.starts_on, i.title`,
      [`${year}-01-01`, `${year}-12-31`, today],
    )
  ).rows;
  const money: TripMoney[] = [];
  for (const trip of trips) {
    const spending = await tripSpending(db, trip.id, today);
    money.push({
      tripId: trip.id,
      title: trip.title,
      spentCents: spending.spentCents,
      budgetCents: trip.budget_cents === null ? null : Number(trip.budget_cents),
      currency: trip.currency,
      rate: trip.fx_rate === null ? null : Number(trip.fx_rate),
      parts: spending.linked.map((t) => ({ id: t.itemId, cents: -t.amountCents })),
    });
  }
  return money;
}
