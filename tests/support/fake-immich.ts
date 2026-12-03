import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Faux serveur d'Immich (lot 6), pour les tests : la version du serveur, la
 * recherche par métadonnées de la version 3.2 (`filter.takenAt`, curseur) et
 * les vignettes. Il vérifie la clé (« x-api-key ») et garde les recherches
 * reçues. Photos fictives : identifiants, dates et villes inventés.
 */
export type FakeAsset = {
  id: string;
  type?: "IMAGE" | "VIDEO";
  /** Instant UTC de la prise de vue. */
  takenAt: string;
  /** Heure locale de la photo (« 2026-05-02T14:30:00 »). */
  localDateTime: string;
  favorite?: boolean;
  trashed?: boolean;
  visibility?: "timeline" | "archive" | "hidden" | "locked";
  latitude?: number | null;
  longitude?: number | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
};

export const FAKE_IMMICH_KEY = "immich-cle-de-test-0123456789abcdef";
/** Clé acceptée mais sans les permissions demandées : le serveur répond 403. */
export const FAKE_IMMICH_WEAK_KEY = "immich-cle-sans-droits-0123456789";

/** Petit JPEG valide (2×2, cyan) : de vrais octets d'image pour la route des vignettes. */
const TINY_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDRooor1D5Q/9k=",
  "base64",
);

export class FakeImmich {
  assets: FakeAsset[] = [];
  version = { major: 3, minor: 4, patch: 0 };
  /** Clé acceptée (la changer simule une clé révoquée dans Immich). */
  apiKey = FAKE_IMMICH_KEY;
  pageSize: number | null = null;
  readonly searches: Record<string, unknown>[] = [];
  /** Identifiants dont la vignette est servie en SVG (doit être refusée par SYLAS). */
  readonly svgAssets = new Set<string>();
  private server: Server | null = null;
  url = "";

  async start(): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const send = (status: number, body: unknown, type = "application/json") => {
          res.writeHead(status, { "content-type": type });
          res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
        };
        const url = new URL(req.url ?? "/", "http://fake-immich");
        if (url.pathname === "/api/server/version" && req.method === "GET")
          return send(200, { ...this.version, prerelease: null, featureLevel: 1 });
        const key = req.headers["x-api-key"];
        if (key === FAKE_IMMICH_WEAK_KEY) return send(403, { message: "Missing required permission: asset.read" });
        if (key !== this.apiKey) return send(401, { message: "Invalid API key" });

        if (url.pathname === "/api/search/metadata" && req.method === "POST") {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
            filter?: { takenAt?: { gte?: string; lt?: string }; visibility?: { in?: string[] }; type?: { in?: string[] } };
            size?: number;
            cursor?: string;
          };
          this.searches.push(body);
          const gte = body.filter?.takenAt?.gte ? Date.parse(body.filter.takenAt.gte) : -Infinity;
          const lt = body.filter?.takenAt?.lt ? Date.parse(body.filter.takenAt.lt) : Infinity;
          const visibility = body.filter?.visibility?.in;
          const types = body.filter?.type?.in;
          const matching = this.assets
            .filter((a) => {
              const at = Date.parse(a.takenAt);
              return (
                at >= gte &&
                at < lt &&
                (!visibility || visibility.includes(a.visibility ?? "timeline")) &&
                (!types || types.includes(a.type ?? "IMAGE"))
              );
            })
            .sort((a, b) => Date.parse(a.takenAt) - Date.parse(b.takenAt));
          const size = Math.min(this.pageSize ?? body.size ?? 250, body.size ?? 250);
          const offset = body.cursor ? Number(body.cursor) : 0;
          const page = matching.slice(offset, offset + size);
          const next = offset + size < matching.length ? String(offset + size) : null;
          return send(200, {
            albums: { items: [], total: 0, count: 0, facets: [] },
            assets: {
              count: page.length,
              total: matching.length,
              facets: [],
              nextPage: null,
              nextCursor: next,
              items: page.map((a) => ({
                id: a.id,
                type: a.type ?? "IMAGE",
                fileCreatedAt: a.takenAt,
                localDateTime: `${a.localDateTime}.000Z`,
                isFavorite: a.favorite ?? false,
                isTrashed: a.trashed ?? false,
                visibility: a.visibility ?? "timeline",
                exifInfo: {
                  latitude: a.latitude ?? null,
                  longitude: a.longitude ?? null,
                  city: a.city ?? null,
                  state: a.state ?? null,
                  country: a.country ?? null,
                },
              })),
            },
          });
        }

        const thumbnail = /^\/api\/assets\/([0-9a-f-]{36})\/thumbnail$/.exec(url.pathname);
        if (thumbnail && req.method === "GET") {
          const id = thumbnail[1]!;
          if (!this.assets.some((a) => a.id === id)) return send(404, { message: "Not found" });
          if (this.svgAssets.has(id)) return send(200, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml");
          return send(200, TINY_JPEG, url.searchParams.get("size") === "preview" ? "image/jpeg" : "image/webp");
        }
        send(404, { message: "Not found" });
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
