import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Fausse Open Library (lot 8), pour les tests d'intégration et de bout en
 * bout : jamais d'appel vers l'extérieur. Elle répond comme le vrai service :
 *
 * - GET /api/books?bibkeys=ISBN:<isbn>&format=json&jscmd=data : la fiche, ou `{}` ;
 * - GET /b/isbn/<isbn>-M.jpg?default=false : une redirection (comme le vrai, vers
 *   l'endroit où l'image est rangée) puis une petite image PNG, ou 404.
 *
 * Livres FICTIFS (ISBN valides, titres inventés). `down = true` : erreurs 500.
 */
export const FAKE_COVER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

export type FakeBook = {
  title: string;
  authors: string[];
  publisher?: string;
  publish_date?: string;
  number_of_pages?: number;
  cover?: boolean;
};

export class FakeOpenLibrary {
  url = "";
  down = false;
  requests: string[] = [];
  books = new Map<string, FakeBook>([
    [
      "9782070368228",
      {
        title: "Le Jardin fictif",
        authors: ["Autrice Exemple"],
        publisher: "Éditions Exemple",
        publish_date: "1972",
        number_of_pages: 320,
        cover: true,
      },
    ],
    ["9781234567897", { title: "Livre sans couverture", authors: ["Auteur Fictif"], publish_date: "March 2019" }],
  ]);
  private server: Server | null = null;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      this.requests.push(`${url.pathname}${url.search}`);
      if (this.down) {
        res.writeHead(500);
        return res.end();
      }
      if (url.pathname === "/api/books") {
        const key = url.searchParams.get("bibkeys") ?? "";
        const isbn = key.replace(/^ISBN:/, "");
        const book = this.books.get(isbn);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(
          JSON.stringify(
            book
              ? {
                  [key]: {
                    title: book.title,
                    authors: book.authors.map((name) => ({ name, url: "https://openlibrary.example.test/a" })),
                    publishers: book.publisher ? [{ name: book.publisher }] : [],
                    publish_date: book.publish_date,
                    number_of_pages: book.number_of_pages,
                    ...(book.cover ? { cover: { medium: `${this.url}/b/isbn/${isbn}-M.jpg` } } : {}),
                  },
                }
              : {},
          ),
        );
      }
      const cover = /^\/b\/isbn\/(\d{13})-M\.jpg$/.exec(url.pathname);
      if (cover) {
        if (!this.books.get(cover[1]!)?.cover) {
          res.writeHead(404);
          return res.end();
        }
        res.writeHead(302, { location: `/rangement/${cover[1]}.png` });
        return res.end();
      }
      if (/^\/rangement\/\d{13}\.png$/.test(url.pathname)) {
        res.writeHead(200, { "content-type": "image/png", "content-length": String(FAKE_COVER.length) });
        return res.end(FAKE_COVER);
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
