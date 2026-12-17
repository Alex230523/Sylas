import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { patchOf } from "../../lib/patch";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { localDate } from "../../lib/time";
import {
  BOOK_FORMAT_IDS,
  BOOK_STATUS_IDS,
  normalizeIsbn,
  readingDates,
  sniffImage,
  type BookFormat,
  type BookStatus,
  type ImageType,
} from "./format";
import { BINDING_IDS, BOOK_GENRE_IDS, type Binding, type BookGenre } from "./library-format";

/**
 * Bibliothèque (lot 8, ADR 0034). Un livre est un élément `book` ; sa fiche
 * vient d'Open Library (scan ou ISBN), de Notion, ou d'Alex. La couverture est
 * gardée ici (500 Ko au plus) : la page ne charge rien depuis l'extérieur.
 */
export type Book = {
  id: string;
  title: string;
  notes: string | null;
  isbn13: string | null;
  authors: string[];
  publisher: string | null;
  publishedYear: number | null;
  pages: number | null;
  format: BookFormat;
  status: BookStatus;
  rating: number | null;
  startedOn: string | null;
  finishedOn: string | null;
  shelf: string | null;
  /** Lot 12 : genre validé, proposition en attente, reliure et mesures saisies. */
  genre: BookGenre | null;
  genreProposal: BookGenre | null;
  genreSource: "openlibrary" | "claude" | null;
  binding: Binding;
  heightCm: number | null;
  thicknessMm: number | null;
  hasCover: boolean;
  source: string;
  loanedTo: string | null;
  createdAt: Date;
};

const MAX_COVER_BYTES = 512_000;
const date = localDaySchema;
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const bookInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  notes: text(5000),
  isbn: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v, ctx) => {
      if (!v) return null;
      const isbn = normalizeIsbn(v);
      if (!isbn) {
        ctx.addIssue({ code: "custom", message: "ISBN invalide (10 ou 13 chiffres, clé de contrôle comprise)" });
        return z.NEVER;
      }
      return isbn;
    }),
  authors: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  publisher: text(200),
  publishedYear: z.number().int().min(1000).max(2100).nullish(),
  pages: z.number().int().min(1).max(100000).nullish(),
  format: z.enum(BOOK_FORMAT_IDS).default("paper"),
  status: z.enum(BOOK_STATUS_IDS).default("to_read"),
  rating: z.number().int().min(1).max(5).nullish(),
  startedOn: date.nullish(),
  finishedOn: date.nullish(),
  shelf: text(100),
  genre: z.enum(BOOK_GENRE_IDS).nullish(),
  binding: z.enum(BINDING_IDS).default("paperback"),
  heightCm: z.number().min(5).max(80).nullish(),
  thicknessMm: z.number().min(1).max(300).nullish(),
});
export const bookPatchSchema = patchOf(bookInputSchema);

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  isbn13: string | null;
  authors: string[];
  publisher: string | null;
  published_year: number | null;
  pages: number | null;
  format: BookFormat;
  status: BookStatus;
  rating: number | null;
  started_on: string | null;
  finished_on: string | null;
  shelf: string | null;
  genre: BookGenre | null;
  genre_proposal: BookGenre | null;
  genre_source: "openlibrary" | "claude" | null;
  binding: Binding;
  height_cm: string | null;
  thickness_mm: string | null;
  has_cover: boolean;
  source: string;
  loaned_to: string | null;
  created_at: Date;
};

const SELECT = `SELECT b.item_id, i.title, i.summary, b.isbn13, b.authors, b.publisher, b.published_year, b.pages, b.format, b.status, b.rating,
       b.started_on::text, b.finished_on::text, b.shelf, b.genre, b.genre_proposal, b.genre_source, b.binding, b.height_cm::text,
       b.thickness_mm::text, (b.cover IS NOT NULL) AS has_cover, i.source, i.created_at,
       (SELECT l.person_name FROM loans l WHERE l.item_id = b.item_id AND l.returned_on IS NULL AND l.direction = 'out') AS loaned_to
  FROM books b JOIN items i ON i.id = b.item_id`;

function toBook(r: Row): Book {
  return {
    id: r.item_id,
    title: r.title,
    notes: r.summary,
    isbn13: r.isbn13,
    authors: r.authors,
    publisher: r.publisher,
    publishedYear: r.published_year,
    pages: r.pages,
    format: r.format,
    status: r.status,
    rating: r.rating,
    startedOn: r.started_on,
    finishedOn: r.finished_on,
    shelf: r.shelf,
    genre: r.genre,
    genreProposal: r.genre_proposal,
    genreSource: r.genre_source,
    binding: r.binding,
    heightCm: r.height_cm === null ? null : Number(r.height_cm),
    thicknessMm: r.thickness_mm === null ? null : Number(r.thickness_mm),
    hasCover: r.has_cover,
    source: r.source,
    loanedTo: r.loaned_to,
    createdAt: r.created_at,
  };
}

/** Contexte « perso » s'il existe : un livre n'est ni Tigerstorm ni Prêt. */
export async function personalContextId(db: Queryable): Promise<string | null> {
  return (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id ?? null;
}

export const bookFilterSchema = z.object({
  status: z.enum(BOOK_STATUS_IDS).optional(),
  q: z.string().trim().max(200).optional(),
});

export async function listBooks(db: Queryable, filter: z.input<typeof bookFilterSchema> = {}): Promise<Book[]> {
  const f = bookFilterSchema.parse(filter);
  const like = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return (
    await db.query<Row>(
      `${SELECT}
        WHERE i.archived_at IS NULL AND ($1::text IS NULL OR b.status = $1)
          AND ($2::text IS NULL OR f_unaccent(lower(i.title)) LIKE f_unaccent(lower($2)) ESCAPE '\\'
               OR EXISTS (SELECT 1 FROM unnest(b.authors) a WHERE f_unaccent(lower(a)) LIKE f_unaccent(lower($2)) ESCAPE '\\')
               OR b.isbn13 = regexp_replace($3, '[^0-9]', '', 'g'))
        ORDER BY CASE b.status WHEN 'reading' THEN 0 WHEN 'to_read' THEN 1 WHEN 'wishlist' THEN 2 WHEN 'read' THEN 3 ELSE 4 END,
                 b.finished_on DESC NULLS LAST, i.title
        LIMIT 1000`,
      [f.status ?? null, like, f.q ?? ""],
    )
  ).rows.map(toBook);
}

export async function getBook(db: Queryable, id: string): Promise<Book | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND b.item_id = $1`, [id])).rows[0];
  return row ? toBook(row) : null;
}

export async function bookByIsbn(db: Queryable, isbn13: string): Promise<Book | null> {
  const row = (await db.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND b.isbn13 = $1`, [isbn13])).rows[0];
  return row ? toBook(row) : null;
}

export type BookCover = { bytes: Buffer; type: ImageType };

/** Vérifie une couverture : 500 Ko au plus, JPEG, PNG ou WebP d'après ses octets. */
export function checkCover(bytes: Buffer): BookCover {
  if (!bytes.length || bytes.length > MAX_COVER_BYTES)
    throw new AppError("INVALID_INPUT", "couverture vide ou trop lourde (500 Ko au plus)");
  const type = sniffImage(bytes);
  if (!type) throw new AppError("INVALID_INPUT", "couverture : JPEG, PNG ou WebP seulement");
  return { bytes, type };
}

/**
 * Ajoute un livre. Un ISBN déjà dans la bibliothèque rend le livre existant
 * (`created: false`) : scanner deux fois le même livre n'en fait pas deux.
 */
export async function createBook(
  db: Queryable,
  input: z.input<typeof bookInputSchema>,
  actor: Actor,
  options: {
    source?: "sylas" | "openlibrary" | "notion";
    externalId?: string;
    cover?: BookCover | null;
    today?: string;
    /** Sujets d'Open Library (lot 12), pour proposer un genre. */
    subjects?: string[] | null;
  } = {},
): Promise<{ id: string; created: boolean }> {
  const data = bookInputSchema.parse(input);
  const today = options.today ?? localDate();
  return withTransaction(db, async (client) => {
    if (data.isbn) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('book-isbn:' || $1))`, [data.isbn]);
      const existing = await bookByIsbn(client, data.isbn);
      if (existing) return { id: existing.id, created: false };
    }
    const given = { startedOn: data.startedOn ?? null, finishedOn: data.finishedOn ?? null };
    // Un livre importé garde ses dates telles quelles : « lu » sans date ne devient pas « lu aujourd'hui » (le récap de l'année le compterait).
    const dates = options.externalId ? given : readingDates(data.status, given, today);
    const item = await createItem(
      client,
      {
        kind: "book",
        title: data.title,
        summary: data.notes,
        contextId: await personalContextId(client),
        source: options.externalId ? "notion" : "sylas",
        externalId: options.externalId ?? null,
      },
      actor,
    );
    await client.query(
      `INSERT INTO books (item_id, isbn13, authors, publisher, published_year, pages, format, status, rating, started_on, finished_on, shelf, cover,
                          cover_type, genre, binding, height_cm, thickness_mm, subjects)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
      [
        item.id,
        data.isbn,
        data.authors,
        data.publisher,
        data.publishedYear ?? null,
        data.pages ?? null,
        data.format,
        data.status,
        data.rating ?? null,
        dates.startedOn,
        dates.finishedOn,
        data.shelf,
        options.cover?.bytes ?? null,
        options.cover?.type ?? null,
        data.genre ?? null,
        data.binding,
        data.heightCm ?? null,
        data.thicknessMm ?? null,
        options.subjects ? options.subjects.map((x) => x.slice(0, 200)).slice(0, 30) : null,
      ],
    );
    await emitEvent(client, {
      type: "inventory.book_added",
      actor,
      itemId: item.id,
      payload: { source: options.source ?? (options.externalId ? "notion" : "sylas"), format: data.format, status: data.status },
    });
    return { id: item.id, created: true };
  });
}

export async function updateBook(
  db: Queryable,
  id: string,
  patch: z.input<typeof bookPatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = bookPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (await client.query<Row>(`${SELECT} WHERE i.archived_at IS NULL AND b.item_id = $1 FOR UPDATE OF b`, [id])).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "livre introuvable");
    if (data.title !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const book = toBook(current);
    const status = data.status ?? book.status;
    const explicit = {
      startedOn: data.startedOn !== undefined ? (data.startedOn ?? null) : book.startedOn,
      finishedOn: data.finishedOn !== undefined ? (data.finishedOn ?? null) : book.finishedOn,
    };
    const dates = data.status && data.status !== book.status ? readingDates(status, explicit, today) : explicit;
    if (dates.startedOn && dates.finishedOn && dates.finishedOn < dates.startedOn) {
      throw new AppError("INVALID_INPUT", "la fin de lecture doit suivre le début");
    }
    if (data.isbn && data.isbn !== book.isbn13) {
      const other = await bookByIsbn(client, data.isbn);
      if (other && other.id !== id) throw new AppError("CONFLICT", "un autre livre a déjà cet ISBN");
    }
    await client.query(
      `UPDATE books SET isbn13 = $2, authors = $3, publisher = $4, published_year = $5, pages = $6, format = $7, status = $8, rating = $9,
              started_on = $10, finished_on = $11, shelf = $12, genre = $13, binding = $14, height_cm = $15, thickness_mm = $16,
              genre_proposal = CASE WHEN $13::text IS NOT NULL THEN NULL ELSE genre_proposal END
        WHERE item_id = $1`,
      [
        id,
        data.isbn !== undefined ? data.isbn : book.isbn13,
        data.authors ?? book.authors,
        data.publisher !== undefined ? data.publisher : book.publisher,
        data.publishedYear !== undefined ? (data.publishedYear ?? null) : book.publishedYear,
        data.pages !== undefined ? (data.pages ?? null) : book.pages,
        data.format ?? book.format,
        status,
        data.rating !== undefined ? (data.rating ?? null) : book.rating,
        dates.startedOn,
        dates.finishedOn,
        data.shelf !== undefined ? data.shelf : book.shelf,
        data.genre !== undefined ? (data.genre ?? null) : book.genre,
        data.binding ?? book.binding,
        data.heightCm !== undefined ? (data.heightCm ?? null) : book.heightCm,
        data.thicknessMm !== undefined ? (data.thicknessMm ?? null) : book.thicknessMm,
      ],
    );
    if (data.genre && data.genre !== book.genre) {
      await emitEvent(client, { type: "inventory.genre_set", actor, itemId: id, payload: { via: "manual", count: 1 } });
    }
    if (status !== book.status) {
      await emitEvent(client, { type: "inventory.book_status", actor, itemId: id, payload: { status } });
    }
  });
}

export async function setBookCover(db: Queryable, id: string, cover: BookCover | null, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    // Nouvelle couverture : la couleur du dos sera recalculée par le navigateur.
    const found = await client.query(`UPDATE books SET cover = $2, cover_type = $3, spine_color = NULL WHERE item_id = $1`, [
      id,
      cover?.bytes ?? null,
      cover?.type ?? null,
    ]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "livre introuvable");
    await emitEvent(client, { type: "inventory.image_changed", actor, itemId: id, payload: { kind: "cover", removed: cover === null } });
  });
}

export async function bookCover(db: Queryable, id: string): Promise<BookCover | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<{ cover: Buffer; cover_type: ImageType }>(
      `SELECT b.cover, b.cover_type FROM books b JOIN items i ON i.id = b.item_id WHERE b.item_id = $1 AND i.archived_at IS NULL AND b.cover IS NOT NULL`,
      [id],
    )
  ).rows[0];
  return row ? { bytes: row.cover, type: row.cover_type } : null;
}

export async function removeBook(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(
      `SELECT 1 FROM books b JOIN items i ON i.id = b.item_id WHERE b.item_id = $1 AND i.archived_at IS NULL`,
      [id],
    );
    if (!found.rowCount) throw new AppError("NOT_FOUND", "livre introuvable");
    // L'ISBN est libéré : le même livre pourra être rescanné.
    await client.query(`UPDATE books SET isbn13 = NULL WHERE item_id = $1`, [id]);
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "inventory.book_removed", target: id });
  });
}

/** Livres finis entre deux dates (Hall of Fame : récap et objectifs de l'année). */
export async function booksReadBetween(db: Queryable, from: string, to: string): Promise<number> {
  return (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM books b JOIN items i ON i.id = b.item_id
        WHERE i.archived_at IS NULL AND b.status = 'read' AND b.finished_on BETWEEN $1::date AND $2::date`,
      [from, to],
    )
  ).rows[0]!.n;
}

/** Nombres de la bibliothèque par état. */
export async function bookCounts(db: Queryable): Promise<Record<BookStatus, number>> {
  const counts = Object.fromEntries(BOOK_STATUS_IDS.map((s) => [s, 0])) as Record<BookStatus, number>;
  const rows = (
    await db.query<{ status: BookStatus; n: number }>(
      `SELECT b.status, count(*)::int AS n FROM books b JOIN items i ON i.id = b.item_id WHERE i.archived_at IS NULL GROUP BY b.status`,
    )
  ).rows;
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}
