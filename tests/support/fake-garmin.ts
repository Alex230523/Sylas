import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Fausse API personnelle de Garmin (lot 20), pour l'intégration et le bout en
 * bout. Elle imite ce que l'on sait de la vraie : jeton rendu en JWT nu
 * contre `Authorization: ApiKey …`, VFC de la nuit par jour, Body Battery en
 * paires [heure, valeur] avec -1 pour « pas de mesure ». Elle compte les
 * requêtes : l'API réelle est parcimonieuse.
 */
export const FAKE_GARMIN_KEY = "cle-garmin-e2e-0000000000";

const jwt = (expSeconds: number) =>
  ["e30", Buffer.from(JSON.stringify({ exp: expSeconds, garmin_guid: "fictif" })).toString("base64url"), "signature"].join(".");

export class FakeGarmin {
  url = "";
  readonly requests: { path: string; auth: string | undefined }[] = [];
  /** Jetons acceptés ; vider l'ensemble simule une clé remplacée. */
  readonly validTokens = new Set<string>();
  /** Valeurs par jour (relatives à aujourd'hui) : VFC en ms, Body Battery la plus haute. */
  hrvByDay = new Map<string, number>();
  batteryByDay = new Map<string, number>();
  private server: Server | null = null;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      this.requests.push({ path: url.pathname, auth: req.headers.authorization });
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(body === undefined ? "" : JSON.stringify(body));
      };
      if (url.pathname === "/personalapitoken-service/personal-api/personal-api-key/token" && req.method === "POST") {
        if (req.headers.authorization !== `ApiKey ${FAKE_GARMIN_KEY}`) return json(401, { error: "invalid key" });
        const token = jwt(Math.floor(Date.now() / 1000) + 24 * 3600 + this.validTokens.size);
        this.validTokens.add(token);
        res.writeHead(200, { "content-type": "text/plain" });
        return res.end(token);
      }
      const bearer = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
      if (!this.validTokens.has(bearer)) return json(401, { error: "unauthorized" });
      const hrv = /^\/hrv-service\/hrv\/daily\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(url.pathname);
      if (hrv) {
        const [from, to] = [hrv[1]!, hrv[2]!];
        const days = [...this.hrvByDay].filter(([d]) => d >= from && d <= to);
        if (!days.length) return json(204, undefined);
        return json(200, {
          hrvSummaries: days.map(([calendarDate, lastNightAvg]) => ({ calendarDate, weeklyAvg: 50, lastNightAvg, status: "BALANCED" })),
        });
      }
      if (url.pathname === "/wellness-service/wellness/bodyBattery/reports/daily") {
        const from = url.searchParams.get("fromDate") ?? "";
        const to = url.searchParams.get("toDate") ?? "";
        return json(
          200,
          [...this.batteryByDay]
            .filter(([d]) => d >= from && d <= to)
            .map(([date, high]) => ({
              date,
              charged: 40,
              drained: 35,
              bodyBatteryValuesArray: [
                [Date.parse(`${date}T04:00:00Z`), -1],
                [Date.parse(`${date}T06:00:00Z`), high],
                [Date.parse(`${date}T18:00:00Z`), Math.max(0, high - 40)],
              ],
            })),
        );
      }
      return json(404, { error: "inconnu" });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
