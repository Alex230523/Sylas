import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Faux Strava pour les tests du lot 5, sur UN serveur local :
 *
 * - /oauth/token : échange de code et renouvellement (le jeton de
 *   rafraîchissement change à chaque fois, comme chez Strava) ; erreurs au
 *   format de Strava ({ message, errors: [{ resource, field, code }] }) ;
 * - /oauth/revoke : authentification « Basic » avec l'application, jeton dans le corps ;
 * - /api/v3/athlete et /api/v3/athlete/activities : jeton « Bearer » exigé.
 *
 * Activités et matériel FICTIFS ; dates relatives à l'horloge réelle.
 */
type Json = Record<string, unknown>;

export const FAKE_STRAVA_CLIENT = { id: "123456", secret: "strava-secret-de-test" };

export class FakeStrava {
  url = "";
  private server: Server | null = null;
  private counter = 0;
  readonly codes = new Set<string>();
  validAccessTokens = new Set<string>();
  validRefreshTokens = new Set<string>();
  revoked: string[] = [];
  readonly requests: { method: string; path: string; auth: string | null }[] = [];
  tokenRequests: Json[] = [];
  athleteId = 987654;
  /** Le prochain appel à l'API répond 429 (limite de Strava). */
  rateLimitNext = false;
  readonly activities: Json[] = [];
  bikes: Json[] = [{ id: "b111", name: "Vélo de route fictif", distance: 1_234_000, primary: true, retired: false }];
  shoes: Json[] = [{ id: "g222", name: "Chaussures fictives", distance: 456_000, primary: true, retired: false }];

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => this.handle(req, res, Buffer.concat(chunks).toString("utf8")));
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  get endpoints() {
    return { authorizeUrl: `${this.url}/oauth/authorize`, tokenUrl: `${this.url}/oauth/token` };
  }

  get apiBase() {
    return `${this.url}/api/v3`;
  }

  /** Code d'autorisation valable une fois (ce que Strava met dans l'adresse de retour). */
  issueCode(): string {
    const code = `code-${++this.counter}-strava`;
    this.codes.add(code);
    return code;
  }

  /** Activité fictive commencée il y a `hoursAgo` heures. */
  addActivity(input: {
    id: number;
    name: string;
    sportType?: string;
    hoursAgo: number;
    distance?: number;
    kudos?: number;
    gearId?: string | null;
  }) {
    this.activities.push({
      id: input.id,
      id_str: String(input.id),
      name: input.name,
      sport_type: input.sportType ?? "Ride",
      type: input.sportType ?? "Ride",
      start_date: new Date(Date.now() - input.hoursAgo * 3_600_000).toISOString(),
      distance: input.distance ?? 25_000,
      moving_time: 3600,
      total_elevation_gain: 210,
      kudos_count: input.kudos ?? 3,
      achievement_count: 1,
      gear_id: input.gearId === undefined ? "b111" : input.gearId,
    });
  }

  private tokens(res: ServerResponse) {
    const access = `access-${++this.counter}-strava`;
    const refresh = `refresh-${++this.counter}-strava`;
    this.validAccessTokens.add(access);
    this.validRefreshTokens.add(refresh);
    send(res, 200, {
      token_type: "Bearer",
      access_token: access,
      expires_at: Math.floor(Date.now() / 1000) + 21_600,
      expires_in: 21_600,
      refresh_token: refresh,
      athlete: { id: this.athleteId },
    });
  }

  private handle(req: IncomingMessage, res: ServerResponse, body: string) {
    const url = new URL(req.url ?? "/", this.url);
    const auth = req.headers.authorization ?? null;
    this.requests.push({ method: req.method ?? "GET", path: url.pathname, auth });

    if (url.pathname === "/oauth/token" && req.method === "POST") {
      const params = Object.fromEntries(new URLSearchParams(body));
      this.tokenRequests.push(params);
      if (params.client_id !== FAKE_STRAVA_CLIENT.id || params.client_secret !== FAKE_STRAVA_CLIENT.secret) {
        return send(res, 401, {
          message: "Authorization Error",
          errors: [{ resource: "Application", field: "client_id", code: "invalid" }],
        });
      }
      if (params.grant_type === "authorization_code") {
        if (!this.codes.delete(params.code ?? "")) {
          return send(res, 400, { message: "Bad Request", errors: [{ resource: "AuthorizationCode", field: "code", code: "invalid" }] });
        }
        return this.tokens(res);
      }
      if (params.grant_type === "refresh_token") {
        if (!this.validRefreshTokens.delete(params.refresh_token ?? "")) {
          return send(res, 400, {
            message: "Bad Request",
            errors: [{ resource: "RefreshToken", field: "refresh_token", code: "invalid" }],
          });
        }
        return this.tokens(res);
      }
      return send(res, 400, { message: "Bad Request" });
    }

    if (url.pathname === "/oauth/revoke" && req.method === "POST") {
      const expected = `Basic ${Buffer.from(`${FAKE_STRAVA_CLIENT.id}:${FAKE_STRAVA_CLIENT.secret}`).toString("base64")}`;
      if (auth !== expected) return send(res, 401, { message: "Authorization Error" });
      const token = new URLSearchParams(body).get("token");
      if (!token) return send(res, 400, { message: "token manquant" });
      this.revoked.push(token);
      this.validRefreshTokens.clear();
      this.validAccessTokens.clear();
      res.writeHead(200).end();
      return;
    }

    if (url.pathname.startsWith("/api/v3/")) {
      const token = /^Bearer (.+)$/.exec(auth ?? "")?.[1] ?? "";
      if (!this.validAccessTokens.has(token)) return send(res, 401, { message: "Authorization Error" });
      if (this.rateLimitNext) {
        this.rateLimitNext = false;
        return send(res, 429, { message: "Rate Limit Exceeded" });
      }
      if (url.pathname === "/api/v3/athlete") {
        return send(res, 200, { id: this.athleteId, firstname: "Alex", bikes: this.bikes, shoes: this.shoes });
      }
      if (url.pathname === "/api/v3/athlete/activities") {
        const after = Number(url.searchParams.get("after") ?? 0) * 1000;
        return send(
          res,
          200,
          this.activities.filter((a) => Date.parse(String(a.start_date)) > after),
        );
      }
    }
    send(res, 404, { message: "Record Not Found" });
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}
