import type { Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { withTransaction } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { bookByIsbn, bookCover, checkCover, createBook, getBook, setBookCover, updateBook } from "./books";
import { normalizeIsbn, sameBook, type BookFormat, type BookStatus, type ImageType } from "./format";

/**
 * « Scanner un livre » (lot 8, ADR 0034) : un ISBN (lu par la caméra ou tapé)
 * devient un livre de la bibliothèque, sa fiche et sa couverture lues dans une
 * source de livres (Open Library, derrière ce port ; un faux en tests).
 *
 * - ISBN déjà là : le livre existant, rien de créé ;
 * - source inconnue de ce livre, absente ou en panne : `found: false`, l'écran
 *   ouvre la fiche à remplir à la main avec l'ISBN déjà posé ;
 * - un livre de même titre (et même auteur) est déjà là sans ISBN — un livre
 *   importé de Notion, saisi à la main : `maybe_duplicate`, l'écran demande
 *   « c'est ce livre-ci ? ». Oui : l'ISBN complète sa fiche (`attachTo`) ;
 *   non : un nouveau livre est créé (`newBook`).
 */
export type BookSource = {
  lookup(isbn13: string): Promise<{
    title: string;
    authors: string[];
    publisher: string | null;
    publishedYear: number | null;
    pages: number | null;
    hasCover: boolean;
    subjects?: string[];
  } | null>;
  cover(isbn13: string): Promise<{ bytes: Buffer; type: ImageType } | null>;
};

export type IsbnCandidate = { id: string; title: string; authors: string[] };

export type ScanResult =
  | { found: true; created: boolean; id: string; title: string }
  | { found: false; isbn13: string; reason: "unknown" | "unavailable" | "disabled" }
  | { found: false; isbn13: string; reason: "maybe_duplicate"; lookup: { title: string; authors: string[] }; candidates: IsbnCandidate[] };

export type ScanOptions = {
  status?: BookStatus;
  format?: BookFormat;
  /** « Non, c'est un autre livre » : ne pas chercher de fiche sans ISBN. */
  newBook?: boolean;
  /** « Oui, c'est ce livre-ci » : l'ISBN complète cette fiche au lieu d'en créer une. */
  attachTo?: string;
};

/** Les livres sans ISBN qui ressemblent à celui-ci (titre, et auteur quand les deux en ont). */
export async function isbnlessMatches(db: Queryable, book: { title: string; authors: string[] }): Promise<IsbnCandidate[]> {
  const rows = (
    await db.query<IsbnCandidate>(
      `SELECT b.item_id AS id, i.title, b.authors FROM books b JOIN items i ON i.id = b.item_id
        WHERE b.isbn13 IS NULL AND i.archived_at IS NULL ORDER BY i.title`,
    )
  ).rows;
  return rows.filter((r) => sameBook(book, r)).slice(0, 5);
}

export async function addBookByIsbn(
  db: Queryable,
  source: BookSource | null,
  isbnInput: string,
  options: ScanOptions,
  actor: Actor,
): Promise<ScanResult> {
  const isbn13 = normalizeIsbn(isbnInput);
  if (!isbn13) throw new AppError("INVALID_INPUT", "ce code n'est pas un ISBN de livre (10 ou 13 chiffres, commençant par 978 ou 979)");
  const existing = await bookByIsbn(db, isbn13);
  if (existing) return { found: true, created: false, id: existing.id, title: existing.title };
  if (options.attachTo) return attachIsbn(db, source, options.attachTo, isbn13, actor);
  if (!source) return { found: false, isbn13, reason: "disabled" };
  let lookup;
  try {
    lookup = await source.lookup(isbn13);
  } catch {
    return { found: false, isbn13, reason: "unavailable" };
  }
  if (!lookup) return { found: false, isbn13, reason: "unknown" };
  if (!options.newBook) {
    const candidates = await isbnlessMatches(db, lookup);
    if (candidates.length)
      return { found: false, isbn13, reason: "maybe_duplicate", lookup: { title: lookup.title, authors: lookup.authors }, candidates };
  }
  let cover = null;
  if (lookup.hasCover) {
    try {
      const raw = await source.cover(isbn13);
      cover = raw ? checkCover(raw.bytes) : null;
    } catch {
      // Une couverture qui manque n'empêche pas d'ajouter le livre.
      cover = null;
    }
  }
  const { id, created } = await createBook(
    db,
    {
      title: lookup.title,
      isbn: isbn13,
      authors: lookup.authors,
      publisher: lookup.publisher,
      publishedYear: lookup.publishedYear,
      pages: lookup.pages,
      status: options.status ?? "to_read",
      format: options.format ?? "paper",
    },
    actor,
    { source: "openlibrary", cover, subjects: lookup.subjects ?? [] },
  );
  return { found: true, created, id, title: lookup.title };
}

/**
 * « C'est ce livre-ci » : l'ISBN va sur la fiche existante (sans ISBN), et ce
 * que la source sait remplit ce qui manque — auteurs, éditeur, année, pages,
 * sujets, couverture. Ce qu'Alex a saisi n'est jamais remplacé.
 */
export async function attachIsbn(
  db: Queryable,
  source: BookSource | null,
  bookId: string,
  isbn13: string,
  actor: Actor,
): Promise<ScanResult> {
  const book = await getBook(db, bookId);
  if (!book) throw new AppError("NOT_FOUND", "livre introuvable");
  if (book.isbn13) throw new AppError("CONFLICT", "ce livre a déjà un ISBN");
  // La source d'abord, hors de la transaction : un appel réseau ne garde pas de verrou ouvert.
  let lookup: Awaited<ReturnType<BookSource["lookup"]>> = null;
  let cover = null;
  if (source) {
    try {
      lookup = await source.lookup(isbn13);
      if (lookup?.hasCover && !(await bookCover(db, bookId))) {
        const raw = await source.cover(isbn13);
        cover = raw ? checkCover(raw.bytes) : null;
      }
    } catch {
      // Source en panne : l'ISBN suffit, la fiche se complétera à la main.
      lookup = null;
    }
  }
  await withTransaction(db, async (client) => {
    await updateBook(
      client,
      bookId,
      {
        isbn: isbn13,
        authors: book.authors.length ? book.authors : (lookup?.authors ?? []),
        publisher: book.publisher ?? lookup?.publisher ?? null,
        publishedYear: book.publishedYear ?? lookup?.publishedYear ?? null,
        pages: book.pages ?? lookup?.pages ?? null,
      },
      actor,
    );
    if (lookup?.subjects?.length) {
      await client.query(`UPDATE books SET subjects = $2 WHERE item_id = $1 AND (subjects IS NULL OR cardinality(subjects) = 0)`, [
        bookId,
        lookup.subjects.map((x) => x.slice(0, 200)).slice(0, 30),
      ]);
    }
    if (cover) await setBookCover(client, bookId, cover, actor);
    await emitEvent(client, { type: "item.updated", actor, itemId: bookId, payload: { fields: ["isbn"] } });
  });
  return { found: true, created: false, id: bookId, title: book.title };
}
