import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Faux iRail (lot 20), pour les tests d'intégration et de bout en bout :
 * jamais d'appel vers la vraie API. Trois gares fictives, des trajets qui
 * partent dans 10, 40 et 70 minutes (le premier en retard, le deuxième
 * supprimé), et une perturbation qui nomme l'une des gares.
 */
export const FAKE_STATIONS = [
  { id: "BE.NMBS.008800001", name: "Gare-Témoin Nord" },
  { id: "BE.NMBS.008800002", name: "Gare-Témoin Sud" },
  { id: "BE.NMBS.008800003", name: "Halte d'Essai" },
] as const;

export class FakeIRail {
  url = "";
  /** Requêtes reçues : chemin et User-Agent (iRail demande qu'on se présente). */
  readonly requests: { path: string; userAgent: string | undefined; query: string }[] = [];
  /** Service en panne : réponses 500. */
  down = false;
  private server: Server | null = null;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      this.requests.push({ path: url.pathname, userAgent: req.headers["user-agent"], query: url.search });
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (this.down || url.searchParams.get("format") !== "json") return send(500, { error: "panne" });
      if (url.pathname === "/stations/") {
        return send(200, {
          version: "1.3",
          station: FAKE_STATIONS.map((s) => ({ id: s.id, name: s.name, standardname: s.name, locationX: "4.0", locationY: "50.0" })),
        });
      }
      if (url.pathname === "/connections/") {
        const now = Math.floor(Date.now() / 1000);
        const trip = (minutes: number, delay: number, canceled: boolean, vias: number) => ({
          departure: {
            station: "Gare-Témoin Nord",
            time: String(now + minutes * 60),
            delay: String(delay * 60),
            platform: "3",
            canceled: canceled ? "1" : "0",
            vehicle: "BE.NMBS.IC1832",
            direction: { name: "Gare-Témoin Sud" },
          },
          arrival: {
            station: "Gare-Témoin Sud",
            time: String(now + (minutes + 42) * 60),
            delay: String(delay * 60),
            platform: "7",
            canceled: "0",
          },
          duration: String(42 * 60),
          ...(vias ? { vias: { number: String(vias), via: [] } } : {}),
        });
        const results = Number(url.searchParams.get("results") ?? 3);
        return send(200, {
          version: "1.3",
          connection: [trip(10, 5, false, 0), trip(40, 0, true, 0), trip(70, 0, false, 1)].slice(0, results),
        });
      }
      if (url.pathname === "/disturbances/") {
        return send(200, {
          version: "1.3",
          disturbance: [
            {
              title: "Travaux entre Gare-Témoin Sud et Halte d'Essai",
              description: "Trafic réduit ce week-end.",
              link: "https://www.belgiantrain.example.test/travaux",
              timestamp: String(Math.floor(Date.now() / 1000)),
            },
            { title: "Grève ailleurs", description: "Rien à voir.", timestamp: "1700000000" },
          ],
        });
      }
      return send(404, { error: "inconnu" });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
