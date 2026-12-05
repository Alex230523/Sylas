import type { Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { bookByIsbn, checkCover, createBook } from "./books";
import { normalizeIsbn, type BookFormat, type BookStatus, type ImageType } from "./format";

/**
 * « Scanner un livre » (lot 8, ADR 0034) : un ISBN (lu par la caméra ou tapé)
 * devient un livre de la bibliothèque, sa fiche et sa couverture lues dans une
 * source de livres (Open Library, derrière ce port ; un faux en tests).
 *
 * - ISBN déjà là : le livre existant, rien de créé ;
 * - source inconnue de ce livre, absente ou en panne : `found: false`, l'écran
 *   ouvre la fiche à remplir à la main avec l'ISBN déjà posé.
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

export type ScanResult =
  | { found: true; created: boolean; id: string; title: string }
  | { found: false; isbn13: string; reason: "unknown" | "unavailable" | "disabled" };

export async function addBookByIsbn(
  db: Queryable,
  source: BookSource | null,
  isbnInput: string,
  options: { status?: BookStatus; format?: BookFormat },
  actor: Actor,
): Promise<ScanResult> {
  const isbn13 = normalizeIsbn(isbnInput);
  if (!isbn13) throw new AppError("INVALID_INPUT", "ce code n'est pas un ISBN de livre (10 ou 13 chiffres, commençant par 978 ou 979)");
  const existing = await bookByIsbn(db, isbn13);
  if (existing) return { found: true, created: false, id: existing.id, title: existing.title };
  if (!source) return { found: false, isbn13, reason: "disabled" };
  let lookup;
  try {
    lookup = await source.lookup(isbn13);
  } catch {
    return { found: false, isbn13, reason: "unavailable" };
  }
  if (!lookup) return { found: false, isbn13, reason: "unknown" };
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
