import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate } from "../../lib/time";

/**
 * « À voir » (24 décembre 2026) : ce qu'Alex a envie de regarder. Une liste tenue à la main dans SYLAS,
 * avec un mot libre sur le moment et un soir prévu facultatif. Rien n'est envoyé à Streameo.
 */
export const WATCHLIST_KINDS = { movie: "Film", series: "Série", video: "Vidéo" } as const;
export type WatchlistKind = keyof typeof WATCHLIST_KINDS;
const KIND_IDS = Object.keys(WATCHLIST_KINDS) as [WatchlistKind, ...WatchlistKind[]];

export type WatchlistItem = {
  id: string;
  title: string;
  kind: WatchlistKind;
  note: string | null;
  plannedOn: string | null;
  seen: boolean;
};

type Row = { id: string; title: string; kind: WatchlistKind; note: string | null; planned_on: string | null; seen_at: Date | null };
const COLUMNS = "id, title, kind, note, planned_on::text AS planned_on, seen_at";
const toItem = (r: Row): WatchlistItem => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  note: r.note,
  plannedOn: r.planned_on,
  seen: r.seen_at !== null,
});

/** À voir : ce qui a un soir prévu d'abord (le plus proche en tête), puis le reste par ancienneté ; puis ce qui a été vu ces 7 derniers jours. */
export async function listWatchlist(db: Queryable): Promise<WatchlistItem[]> {
  const rows = await db.query<Row>(
    `SELECT ${COLUMNS} FROM media_watchlist
      WHERE seen_at IS NULL OR seen_at > now() - interval '7 days'
      ORDER BY (seen_at IS NOT NULL), planned_on NULLS LAST, created_at`,
  );
  return rows.rows.map(toItem);
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const watchlistInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(KIND_IDS).default("movie"),
  note: optionalText(200),
  plannedOn: z
    .string()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || isLocalDate(v), "date attendue (AAAA-MM-JJ)"),
});

export async function addToWatchlist(db: Queryable, input: z.input<typeof watchlistInputSchema>, actor: Actor): Promise<WatchlistItem> {
  const data = watchlistInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<Row>(`INSERT INTO media_watchlist (title, kind, note, planned_on) VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`, [
        data.title,
        data.kind,
        data.note,
        data.plannedOn,
      ])
    ).rows[0]!;
    await emitEvent(client, { type: "media.watchlist_changed", actor, payload: { action: "added", kind: data.kind } });
    return toItem(row);
  });
}

/** Coche « vu » (ou décoche). */
export async function setWatchlistSeen(db: Queryable, id: string, seen: boolean, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: WatchlistKind }>(
        `UPDATE media_watchlist SET seen_at = CASE WHEN $2 THEN now() END WHERE id = $1 RETURNING kind`,
        [id, seen],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "envie introuvable");
    await emitEvent(client, { type: "media.watchlist_changed", actor, payload: { action: seen ? "seen" : "unseen", kind: row.kind } });
  });
}

export async function removeFromWatchlist(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (await client.query<{ kind: WatchlistKind }>(`DELETE FROM media_watchlist WHERE id = $1 RETURNING kind`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "envie introuvable");
    await emitEvent(client, { type: "media.watchlist_changed", actor, payload: { action: "removed", kind: row.kind } });
  });
}
