import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { createTask, setTaskStatus } from "../tasks/tasks";
import { personalContextId } from "./books";
import { BOOK_GENRES, type BookGenre } from "./library-format";

/**
 * L'espace « Livres » des proches (lot 16, ADR 0046) : ce qu'un proche voit de
 * la bibliothèque d'Alex, et ses demandes d'emprunt.
 *
 * Un proche ne voit que des livres qu'Alex possède (pas ses envies), et
 * seulement leur fiche publique : titre, auteurs, année, pages, genre,
 * couverture, disponible ou non. Jamais les notes d'Alex, sa note, son état de
 * lecture, l'étagère, ni à qui un livre est prêté. Toute lecture de l'espace
 * passe par ce fichier : c'est la liste des colonnes qui fait la barrière.
 */
export type SharedBook = {
  id: string;
  title: string;
  authors: string[];
  publishedYear: number | null;
  pages: number | null;
  genre: string | null;
  hasCover: boolean;
  available: boolean;
  /** Ce proche a une demande en cours pour ce livre. */
  requested: boolean;
};

/** Un livre visible des proches : possédé (pas une envie), pas archivé. */
const SHARED = `b.status <> 'wishlist' AND i.archived_at IS NULL`;

/** Une demande en cours : ni annulée, ni tranchée par Alex (tâche close), ni suivie d'un prêt. */
const PENDING = `r.cancelled_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.item_id = r.task_item_id AND t.status IN ('done', 'cancelled'))
  AND NOT EXISTS (SELECT 1 FROM items ti WHERE ti.id = r.task_item_id AND ti.archived_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.item_id = r.book_item_id AND l.created_at >= r.created_at)`;

type Row = {
  item_id: string;
  title: string;
  authors: string[];
  published_year: number | null;
  pages: number | null;
  genre: string | null;
  has_cover: boolean;
  available: boolean;
  requested: boolean;
};

export const sharedBookFilterSchema = z.object({ q: z.string().trim().max(200).optional() });

export async function listSharedBooks(
  db: Queryable,
  userId: string,
  filter: z.input<typeof sharedBookFilterSchema> = {},
): Promise<SharedBook[]> {
  const f = sharedBookFilterSchema.parse(filter);
  const like = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const rows = (
    await db.query<Row>(
      `SELECT b.item_id, i.title, b.authors, b.published_year, b.pages, b.genre, (b.cover IS NOT NULL) AS has_cover,
              NOT EXISTS (SELECT 1 FROM loans l WHERE l.item_id = b.item_id AND l.returned_on IS NULL AND l.direction = 'out') AS available,
              EXISTS (SELECT 1 FROM member_book_requests r WHERE r.book_item_id = b.item_id AND r.user_id = $1 AND ${PENDING}) AS requested
         FROM books b JOIN items i ON i.id = b.item_id
        WHERE ${SHARED}
          AND ($2::text IS NULL OR f_unaccent(lower(i.title)) LIKE f_unaccent(lower($2)) ESCAPE '\\'
               OR EXISTS (SELECT 1 FROM unnest(b.authors) a WHERE f_unaccent(lower(a)) LIKE f_unaccent(lower($2)) ESCAPE '\\'))
        ORDER BY f_unaccent(lower(i.title))
        LIMIT 1000`,
      [userId, like],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.item_id,
    title: r.title,
    authors: r.authors,
    publishedYear: r.published_year,
    pages: r.pages,
    genre: r.genre && r.genre in BOOK_GENRES ? BOOK_GENRES[r.genre as BookGenre] : null,
    hasCover: r.has_cover,
    available: r.available,
    requested: r.requested,
  }));
}

/** La couverture d'un livre visible des proches (jamais celle d'une envie). */
export async function sharedBookCover(db: Queryable, id: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<{ cover: Buffer; cover_type: string }>(
      `SELECT b.cover, b.cover_type FROM books b JOIN items i ON i.id = b.item_id WHERE b.item_id = $1 AND ${SHARED} AND b.cover IS NOT NULL`,
      [id],
    )
  ).rows[0];
  return row ? { bytes: row.cover, type: row.cover_type } : null;
}

/**
 * Un proche demande un livre : une tâche « à trier » naît pour Alex, reliée
 * au livre. Une seule demande en cours par livre et par proche.
 */
export async function requestBorrow(db: Queryable, userId: string, bookId: string, actor: Actor): Promise<{ requestId: string }> {
  return withTransaction(db, async (client) => {
    const book = (
      await client.query<{ title: string; available: boolean }>(
        `SELECT i.title, NOT EXISTS (SELECT 1 FROM loans l WHERE l.item_id = b.item_id AND l.returned_on IS NULL AND l.direction = 'out') AS available
           FROM books b JOIN items i ON i.id = b.item_id WHERE b.item_id = $1 AND ${SHARED}`,
        [bookId],
      )
    ).rows[0];
    if (!book) throw new AppError("NOT_FOUND", "livre introuvable");
    if (!book.available) throw new AppError("CONFLICT", "ce livre est déjà prêté");
    const member = (await client.query<{ name: string }>(`SELECT name FROM "user" WHERE id = $1 AND role = 'member' FOR UPDATE`, [userId]))
      .rows[0];
    if (!member) throw new AppError("FORBIDDEN", "réservé aux proches");
    const pending = await client.query(`SELECT 1 FROM member_book_requests r WHERE r.user_id = $1 AND r.book_item_id = $2 AND ${PENDING}`, [
      userId,
      bookId,
    ]);
    if (pending.rowCount) throw new AppError("CONFLICT", "demande déjà envoyée");
    const task = await createTask(
      client,
      {
        title: `Prêter « ${book.title} » à ${member.name}`.slice(0, 300),
        status: "inbox",
        contextId: await personalContextId(client),
      },
      actor,
    );
    await linkItems(client, { fromItemId: task.id, toItemId: bookId, relation: "involves" }, actor);
    const request = (
      await client.query<{ id: string }>(
        `INSERT INTO member_book_requests (user_id, book_item_id, task_item_id) VALUES ($1, $2, $3) RETURNING id`,
        [userId, bookId, task.id],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "member.book_requested", actor, itemId: bookId, payload: { requestId: request.id } });
    return { requestId: request.id };
  });
}

/** Le proche retire sa demande en cours ; la tâche d'Alex s'annule avec elle. */
export async function cancelBorrowRequest(db: Queryable, userId: string, bookId: string, actor: Actor): Promise<void> {
  return withTransaction(db, async (client) => {
    const request = (
      await client.query<{ id: string; task_item_id: string | null }>(
        `UPDATE member_book_requests r SET cancelled_at = now()
          WHERE r.user_id = $1 AND r.book_item_id = $2 AND ${PENDING}
          RETURNING r.id, r.task_item_id`,
        [userId, bookId],
      )
    ).rows[0];
    if (!request) throw new AppError("NOT_FOUND", "aucune demande en cours");
    // La demande était en cours : sa tâche n'est ni close ni archivée.
    if (request.task_item_id) await setTaskStatus(client, request.task_item_id, "cancelled", actor);
    await emitEvent(client, { type: "member.book_request_cancelled", actor, itemId: bookId, payload: { requestId: request.id } });
  });
}
