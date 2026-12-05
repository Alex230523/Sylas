import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { BOOK_GENRE_IDS, type BookGenre } from "./library-format";

/**
 * Genre des livres (lot 12, ADR 0039) : le pré-tri range par genre. Le worker
 * propose (sujets d'Open Library, sinon Claude d'après le titre et l'auteur) ;
 * Alex valide, un par un ou tous d'un coup. Un genre choisi à la main n'est
 * jamais remplacé par une proposition.
 */

/** Trois essais au plus par livre, puis il attend un genre choisi à la main. */
export const MAX_GENRE_ATTEMPTS = 3;

export type GenreJob = { id: string; title: string; authors: string[]; isbn13: string | null; subjects: string[] | null };

/** Livres sans genre ni proposition, à traiter par le worker. */
export async function pendingGenres(db: Queryable, limit: number): Promise<GenreJob[]> {
  return (
    await db.query<GenreJob>(
      `SELECT b.item_id AS id, i.title, b.authors, b.isbn13, b.subjects
         FROM books b JOIN items i ON i.id = b.item_id
        WHERE i.archived_at IS NULL AND b.genre IS NULL AND b.genre_proposal IS NULL AND b.genre_attempts < $2
        ORDER BY i.created_at, b.item_id LIMIT $1`,
      [limit, MAX_GENRE_ATTEMPTS],
    )
  ).rows;
}

/** Sujets lus dans Open Library (une liste vide : demandés, aucun). */
export async function recordSubjects(db: Queryable, id: string, subjects: string[]): Promise<void> {
  await db.query(`UPDATE books SET subjects = $2 WHERE item_id = $1`, [id, subjects.map((s) => s.slice(0, 200)).slice(0, 30)]);
}

/** Une proposition de genre (ou un essai raté) ; rien si Alex a choisi entre-temps. */
export async function recordGenreProposal(
  db: Queryable,
  id: string,
  result: { genre: BookGenre; source: "openlibrary" | "claude" } | { failed: true },
  actor: Actor,
): Promise<void> {
  await withTransaction(db, async (client) => {
    if ("failed" in result) {
      await client.query(`UPDATE books SET genre_attempts = genre_attempts + 1 WHERE item_id = $1 AND genre IS NULL`, [id]);
      return;
    }
    const updated = await client.query(
      `UPDATE books SET genre_proposal = $2, genre_source = $3, genre_attempts = genre_attempts + 1 WHERE item_id = $1 AND genre IS NULL`,
      [id, result.genre, result.source],
    );
    if (updated.rowCount)
      await emitEvent(client, { type: "inventory.genre_proposed", actor, itemId: id, payload: { source: result.source } });
  });
}

export type GenreProposal = { id: string; title: string; authors: string[]; proposal: BookGenre; source: "openlibrary" | "claude" };

/** Propositions en attente de validation. */
export async function genreProposals(db: Queryable): Promise<GenreProposal[]> {
  return (
    await db.query<GenreProposal>(
      `SELECT b.item_id AS id, i.title, b.authors, b.genre_proposal AS proposal, b.genre_source AS source
         FROM books b JOIN items i ON i.id = b.item_id
        WHERE i.archived_at IS NULL AND b.genre IS NULL AND b.genre_proposal IS NOT NULL
        ORDER BY b.genre_proposal, i.title LIMIT 1000`,
    )
  ).rows;
}

export const acceptGenresSchema = z
  .array(z.object({ id: z.uuid(), genre: z.enum(BOOK_GENRE_IDS) }))
  .min(1)
  .max(1000);

/** Alex valide (ou corrige) des propositions : le genre est posé, la proposition effacée. */
export async function acceptGenres(db: Queryable, input: z.input<typeof acceptGenresSchema>, actor: Actor): Promise<number> {
  const items = acceptGenresSchema.parse(input);
  return withTransaction(db, async (client) => {
    let count = 0;
    for (const item of items) {
      const r = await client.query(
        `UPDATE books b SET genre = $2, genre_proposal = NULL FROM items i
          WHERE b.item_id = $1 AND i.id = b.item_id AND i.archived_at IS NULL`,
        [item.id, item.genre],
      );
      count += r.rowCount ?? 0;
    }
    if (count) await emitEvent(client, { type: "inventory.genre_set", actor, payload: { via: "proposal", count } });
    return count;
  });
}

/** Nombres pour l'écran : livres sans genre, propositions en attente. */
export async function genreCounts(db: Queryable): Promise<{ withoutGenre: number; proposals: number }> {
  return (
    await db.query<{ withoutGenre: number; proposals: number }>(
      `SELECT count(*) FILTER (WHERE b.genre IS NULL)::int AS "withoutGenre",
              count(*) FILTER (WHERE b.genre IS NULL AND b.genre_proposal IS NOT NULL)::int AS proposals
         FROM books b JOIN items i ON i.id = b.item_id WHERE i.archived_at IS NULL`,
    )
  ).rows[0]!;
}
