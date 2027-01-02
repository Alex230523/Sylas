import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Fausse API Routes de Google (ADR 0086), pour les tests d'intégration et de bout en bout : jamais d'appel vers
 * la vraie. Une seule clé est acceptée ; la durée dépend du moyen de transport ; une adresse qui contient
 * « introuvable » ne donne aucun itinéraire.
 */
export const FAKE_ROUTES_KEY = "cle-fictive-de-test-itineraires-0001";
const SECONDS: Record<string, number> = { TRANSIT: 27 * 60, BICYCLE: 19 * 60, WALK: 58 * 60, DRIVE: 14 * 60 };

export class FakeGoogleRoutes {
  url = "";
  /** Requêtes reçues : corps, masque de champs. La clé n'est pas gardée. */
  readonly requests: { body: Record<string, unknown>; fieldMask: string | undefined; keyOk: boolean }[] = [];
  down = false;
  limited = false;
  private server: Server | null = null;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(body));
        };
        if (req.method !== "POST" || req.url !== "/directions/v2:computeRoutes") return send(404, { error: { code: 404 } });
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        } catch {
          return send(400, { error: { code: 400 } });
        }
        const keyOk = req.headers["x-goog-api-key"] === FAKE_ROUTES_KEY;
        this.requests.push({ body, fieldMask: req.headers["x-goog-fieldmask"] as string | undefined, keyOk });
        if (this.down) return send(503, { error: { code: 503 } });
        if (this.limited) return send(429, { error: { code: 429 } });
        if (!keyOk) return send(403, { error: { code: 403, status: "PERMISSION_DENIED" } });
        const addresses = [body.origin, body.destination].map((w) => String((w as { address?: string } | undefined)?.address ?? ""));
        if (addresses.some((a) => a.includes("introuvable"))) return send(200, {});
        const seconds = SECONDS[String(body.travelMode)];
        if (!seconds) return send(400, { error: { code: 400 } });
        return send(200, { routes: [{ duration: `${seconds}s`, distanceMeters: 6200 }] });
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
