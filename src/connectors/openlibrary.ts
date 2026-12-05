import { z } from "zod";
import { sniffImage, type ImageType } from "../domains/inventory/format";

/**
 * Open Library (lot 8, ADR 0034) : la fiche d'un livre à partir de son ISBN,
 * et sa couverture. Service public et gratuit, sans clé ; on n'y envoie que
 * l'ISBN. Appelé par le serveur (jamais par le navigateur) quand Alex scanne
 * ou tape un ISBN.
 *
 * - une seule requête de fiche, 10 s au plus, réponse de 1 Mo au plus ;
 * - la couverture suit au plus 3 redirections, seulement vers Open Library
 *   ou archive.org (où elle est rangée), en https (ou l'hôte configuré en
 *   test) ; image JPEG, PNG ou WebP de 500 Ko au plus, vérifiée sur ses
 *   octets ;
 * - Open Library absent ou en panne : `OpenLibraryUnavailableError`, et
 *   l'écran propose de remplir la fiche à la main.
 */
export type BookLookup = {
  title: string;
  authors: string[];
  publisher: string | null;
  publishedYear: number | null;
  pages: number | null;
  hasCover: boolean;
  /** Sujets du catalogue (lot 12) : ils servent à proposer un genre. */
  subjects: string[];
};

export class OpenLibraryUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenLibraryUnavailableError";
  }
}

const MAX_JSON_BYTES = 1024 * 1024;
const MAX_COVER_BYTES = 512_000;
const USER_AGENT = "SYLAS/1.0 (gestion personnelle, auto-hébergée)";

const bookSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().optional(),
  authors: z.array(z.object({ name: z.string() })).optional(),
  publishers: z.array(z.object({ name: z.string() })).optional(),
  publish_date: z.string().optional(),
  number_of_pages: z.number().optional(),
  cover: z.record(z.string(), z.string()).optional(),
  subjects: z.array(z.object({ name: z.string() })).optional(),
});

/** Année d'une date d'Open Library (« 2003 », « March 2003 », « 12 mars 2003 »). */
export function yearOf(value: string | undefined): number | null {
  const match = /\b(1[5-9]\d{2}|20\d{2}|2100)\b/.exec(value ?? "");
  return match ? Number(match[1]) : null;
}

export function parseBooksApi(raw: unknown, isbn13: string): BookLookup | null {
  if (!raw || typeof raw !== "object") throw new OpenLibraryUnavailableError("réponse d'Open Library mal formée");
  const entry = (raw as Record<string, unknown>)[`ISBN:${isbn13}`];
  if (entry === undefined) return null;
  const parsed = bookSchema.safeParse(entry);
  if (!parsed.success) return null;
  const b = parsed.data;
  const title = [b.title, b.subtitle].filter(Boolean).join(" : ").replace(/\s+/g, " ").trim().slice(0, 300);
  const pages =
    b.number_of_pages && Number.isInteger(b.number_of_pages) && b.number_of_pages > 0 && b.number_of_pages <= 100000
      ? b.number_of_pages
      : null;
  return {
    title,
    authors: (b.authors ?? [])
      .map((a) => a.name.replace(/\s+/g, " ").trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 20),
    publisher: b.publishers?.[0]?.name.trim().slice(0, 200) || null,
    publishedYear: yearOf(b.publish_date),
    pages,
    hasCover: Boolean(b.cover && Object.keys(b.cover).length),
    subjects: (b.subjects ?? [])
      .map((x) => x.name.replace(/\s+/g, " ").trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 30),
  };
}

type Fetch = typeof fetch;

export function createOpenLibrary(options: { baseUrl: string; coversUrl: string; fetch?: Fetch; timeoutMs?: number }) {
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");
  const covers = options.coversUrl.replace(/\/+$/, "");
  const coversHost = new URL(covers).host;

  async function get(url: string): Promise<Response> {
    try {
      return await doFetch(url, {
        headers: { "user-agent": USER_AGENT, accept: "application/json, image/*" },
        redirect: "manual",
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });
    } catch {
      throw new OpenLibraryUnavailableError("Open Library injoignable");
    }
  }

  /** Une redirection n'est suivie que vers Open Library ou archive.org (où les couvertures sont rangées). */
  function allowedRedirect(target: URL): boolean {
    if (target.host === coversHost) return true;
    if (target.protocol !== "https:") return false;
    return (
      target.hostname === "openlibrary.org" ||
      target.hostname.endsWith(".openlibrary.org") ||
      target.hostname.endsWith(".archive.org") ||
      target.hostname === "archive.org"
    );
  }

  return {
    async lookup(isbn13: string): Promise<BookLookup | null> {
      if (!/^97[89]\d{10}$/.test(isbn13)) return null;
      const response = await get(`${base}/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`);
      if (!response.ok) throw new OpenLibraryUnavailableError(`Open Library : HTTP ${response.status}`);
      const text = await response.text();
      if (text.length > MAX_JSON_BYTES) throw new OpenLibraryUnavailableError("réponse d'Open Library trop grande");
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new OpenLibraryUnavailableError("réponse d'Open Library mal formée");
      }
      return parseBooksApi(raw, isbn13);
    },

    /** Couverture moyenne ; `null` si Open Library n'en a pas (ou si elle n'est pas une image acceptée). */
    async cover(isbn13: string): Promise<{ bytes: Buffer; type: ImageType } | null> {
      if (!/^97[89]\d{10}$/.test(isbn13)) return null;
      let url = new URL(`${covers}/b/isbn/${isbn13}-M.jpg?default=false`);
      for (let hop = 0; hop <= 3; hop++) {
        const response = await get(url.href);
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get("location");
          if (!location || hop === 3) return null;
          const next = new URL(location, url);
          if (!allowedRedirect(next)) return null;
          url = next;
          continue;
        }
        if (response.status === 404) return null;
        if (!response.ok) throw new OpenLibraryUnavailableError(`couverture : HTTP ${response.status}`);
        const length = Number(response.headers.get("content-length") ?? 0);
        if (length > MAX_COVER_BYTES) return null;
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!bytes.length || bytes.length > MAX_COVER_BYTES) return null;
        const type = sniffImage(bytes);
        return type ? { bytes, type } : null;
      }
      return null;
    },
  };
}

export type OpenLibrary = ReturnType<typeof createOpenLibrary>;
