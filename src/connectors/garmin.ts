import { z } from "zod";
import { addDays, localDate } from "../lib/time";
import { emitEvent } from "../lib/events/events";
import { saveDailyMetrics } from "../domains/health/metrics";
import type { DailyMetric } from "../domains/health/measures";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Garmin (Body Battery et VFC) » — lot 20, en lecture seule.
 *
 * Alex porte une montre Garmin. Le plus gros (séances, sommeil, pas, pouls au
 * repos) passe par Apple Santé : Garmin Connect y écrit, et Health Auto Export
 * l'envoie déjà à SYLAS. Ce connecteur n'apporte que ce qu'Apple Santé ne
 * reçoit pas — la Body Battery et la variabilité cardiaque de la nuit — par
 * l'API personnelle de Garmin, avec une clé qu'Alex crée lui-même dans
 * Garmin Connect (30 jours à un an). Une valeur par jour et par mesure : la
 * règle des sources (src/domains/health/metrics.ts) empêche tout doublon.
 *
 * L'API n'a pas de documentation publique hors du compte Garmin, et elle
 * bloque au-delà de quelques dizaines de requêtes par jour : un passage toutes
 * les six heures, trois requêtes au plus (jeton de 24 h gardé, chiffré). Les
 * réponses sont lues avec tolérance ; ce qui ne se lit pas est ignoré et compté.
 */
export const GARMIN_API = "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const TIMEOUT_MS = 20_000;
/** Jours relus à chaque passage (Garmin recalcule la nuit et la journée en cours). */
const DAYS_PER_RUN = 3;
const FIRST_RUN_DAYS = 14;

export const garminConfigSchema = z.object({ apiUrl: z.url().default(GARMIN_API) });
export const garminSecretsSchema = z.object({
  apiKey: z.string().min(10).max(500),
  accessToken: z.string().max(5000).nullable().default(null),
  accessTokenExpiresAt: z.string().nullable().default(null),
});

type Config = z.infer<typeof garminConfigSchema>;
type Secrets = z.infer<typeof garminSecretsSchema>;

export type GarminDeps = { fetch?: typeof fetch; now?: () => Date };

/** Fin de validité d'un jeton : la date `exp` du JWT, sinon 23 heures (Garmin les donne pour 24 h). */
export function tokenExpiry(token: string, now: Date): Date {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    if (typeof payload.exp === "number" && payload.exp * 1000 > now.getTime()) return new Date(payload.exp * 1000);
  } catch {
    // Pas un JWT lisible : la durée annoncée par Garmin.
  }
  return new Date(now.getTime() + 23 * 3_600_000);
}

/** Le jeton rendu par Garmin : le JWT seul, ou un objet JSON qui le porte. */
export function readToken(body: string): string | null {
  const text = body.trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const data = JSON.parse(text) as Record<string, unknown>;
      const token = data.access_token ?? data.accessToken ?? data.token;
      return typeof token === "string" && token.length > 10 ? token : null;
    } catch {
      return null;
    }
  }
  return /^[A-Za-z0-9._-]{10,5000}$/.test(text.replace(/^"|"$/g, "")) ? text.replace(/^"|"$/g, "") : null;
}

const asNumber = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const asDay = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** Tous les objets d'une réponse (tableau, objet, ou objet qui contient un tableau), à plat. */
function objectsOf(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw.flatMap(objectsOf);
  if (!raw || typeof raw !== "object") return [];
  const record = raw as Record<string, unknown>;
  const nested = Object.values(record).filter((v) => Array.isArray(v) && v.some((x) => x && typeof x === "object" && !Array.isArray(x)));
  return [record, ...nested.flatMap(objectsOf)];
}

/**
 * Variabilité cardiaque de la nuit, par jour (moyenne de la nuit, en ms).
 * Garmin range chaque nuit sous son jour (`calendarDate`), le matin du réveil.
 */
export function parseHrv(raw: unknown): DailyMetric[] {
  const out = new Map<string, number>();
  for (const o of objectsOf(raw)) {
    const day = asDay(o.calendarDate) ?? asDay(o.date);
    const summary = (o.hrvSummary && typeof o.hrvSummary === "object" ? o.hrvSummary : o) as Record<string, unknown>;
    const value = asNumber(summary.lastNightAvg) ?? asNumber(summary.lastNightAverage);
    if (day && value !== null && value > 0 && value < 400) out.set(day, Math.round(value));
  }
  return [...out].map(([day, value]) => ({ kind: "hrv", day, value }));
}

/**
 * Body Battery du jour : la plus haute valeur (le plus souvent au réveil).
 * Garmin donne des paires [heure, valeur] ; -1 et -2 veulent dire « pas de
 * mesure ». Sans série, le plus haut annoncé par le résumé du jour.
 */
export function parseBodyBattery(raw: unknown): DailyMetric[] {
  const out = new Map<string, number>();
  for (const o of objectsOf(raw)) {
    const day = asDay(o.date) ?? asDay(o.calendarDate);
    if (!day) continue;
    const series = Array.isArray(o.bodyBatteryValuesArray) ? o.bodyBatteryValuesArray : [];
    const values = series
      .map((p) => (Array.isArray(p) ? asNumber(p[p.length - 1]) : null))
      .filter((v): v is number => v !== null && v >= 0 && v <= 100);
    const high = values.length ? Math.max(...values) : (asNumber(o.bodyBatteryHighestValue) ?? asNumber(o.highestValue));
    if (high !== null && high >= 0 && high <= 100) out.set(day, Math.max(out.get(day) ?? 0, Math.round(high)));
  }
  return [...out].map(([day, value]) => ({ kind: "body_battery", day, value }));
}

export type GarminClient = {
  token(): Promise<{ token: string; expiresAt: Date }>;
  get(path: string, token: string): Promise<unknown>;
};

export function createGarminClient(config: Config, apiKey: string, deps: GarminDeps & { signal?: AbortSignal } = {}): GarminClient {
  const base = config.apiUrl.replace(/\/+$/, "");
  const doFetch = deps.fetch ?? fetch;
  const send = async (url: string, init: RequestInit) => {
    try {
      const signals = [AbortSignal.timeout(TIMEOUT_MS), deps.signal].filter((s): s is AbortSignal => Boolean(s));
      return await doFetch(url, { ...init, signal: AbortSignal.any(signals), redirect: "error" });
    } catch {
      throw new Error("Garmin ne répond pas (réseau)");
    }
  };
  return {
    async token() {
      const response = await send(`${base}${TOKEN_PATH}`, { method: "POST", headers: { authorization: `ApiKey ${apiKey}` } });
      if (response.status === 401 || response.status === 403) {
        throw new ConnectorAuthError(
          "clé Garmin refusée ou expirée : crée une nouvelle clé dans Garmin Connect, puis colle-la dans Réglages › Sport",
        );
      }
      if (response.status === 429) throw new Error("Garmin limite les lectures pour aujourd'hui : nouvel essai au passage suivant");
      if (!response.ok) throw new Error(`Garmin a répondu HTTP ${response.status} à la demande de jeton`);
      const token = readToken(await response.text());
      if (!token) throw new Error("jeton de Garmin illisible");
      return { token, expiresAt: tokenExpiry(token, deps.now?.() ?? new Date()) };
    },
    async get(path, token) {
      const response = await send(`${base}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
      if (response.status === 204 || response.status === 404) return null;
      if (response.status === 401) throw new ConnectorAuthError("jeton Garmin refusé");
      if (response.status === 429) throw new Error("Garmin limite les lectures pour aujourd'hui : nouvel essai au passage suivant");
      if (!response.ok) throw new Error(`Garmin a répondu HTTP ${response.status}`);
      const text = await response.text();
      if (text.length > 5 * 1024 * 1024) throw new Error("réponse de Garmin trop grande");
      try {
        return text.trim() ? (JSON.parse(text) as unknown) : null;
      } catch {
        throw new Error("réponse de Garmin illisible");
      }
    },
  };
}

/** Chemins de l'API personnelle (tirés de sa référence OpenAPI, lue par d'autres intégrations ; à confirmer sur un vrai compte). */
export const garminPaths = {
  hrv: (from: string, to: string) => `/hrv-service/hrv/daily/${from}/${to}`,
  bodyBattery: (from: string, to: string) => `/wellness-service/wellness/bodyBattery/reports/daily?fromDate=${from}&toDate=${to}`,
};

export function garminConnector(deps: GarminDeps = {}): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "garmin",
    module: "sport",
    label: "Garmin (Body Battery et VFC)",
    description: "Body Battery et variabilité cardiaque de la nuit, que Garmin n'écrit pas dans Apple Santé. Lecture seule.",
    configSchema: garminConfigSchema,
    secretsSchema: garminSecretsSchema,
    defaultIntervalMinutes: 360,
    async sync(ctx) {
      const now = deps.now?.() ?? new Date();
      const client = createGarminClient(ctx.config, ctx.secrets.apiKey, { ...deps, signal: ctx.signal });
      let token = ctx.secrets.accessToken;
      const expiresAt = ctx.secrets.accessTokenExpiresAt ? new Date(ctx.secrets.accessTokenExpiresAt) : null;
      const fresh = async () => {
        const next = await client.token();
        await ctx.saveSecrets({ ...ctx.secrets, accessToken: next.token, accessTokenExpiresAt: next.expiresAt.toISOString() });
        return next.token;
      };
      if (!token || !expiresAt || expiresAt.getTime() - now.getTime() < 3_600_000) token = await fresh();
      const today = localDate(now);
      const from = addDays(today, -((ctx.cursor ? DAYS_PER_RUN : FIRST_RUN_DAYS) - 1));
      const read = async (path: string) => {
        try {
          return await client.get(path, token!);
        } catch (error) {
          // Un jeton refusé avant son heure (clé remplacée) : un seul nouveau jeton, puis « à réautoriser ».
          if (!(error instanceof ConnectorAuthError)) throw error;
          token = await fresh();
          return client.get(path, token);
        }
      };
      const metrics = [
        ...parseHrv(await read(garminPaths.hrv(from, today))),
        ...parseBodyBattery(await read(garminPaths.bodyBattery(from, today))),
      ];
      const saved = await saveDailyMetrics(ctx.client, ctx.keyring, metrics, "garmin");
      if (saved) {
        await emitEvent(ctx.client, {
          type: "health.metrics_received",
          actor: `connector:${ctx.connectorId}`,
          payload: { count: saved, kinds: [...new Set(metrics.map((m) => m.kind))].sort() },
        });
      }
      return { cursor: today, counts: { updated: saved } };
    },
  };
}

export const garmin = garminConnector();
