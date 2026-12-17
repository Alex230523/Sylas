import { z } from "zod";
import type { Disturbance, TrainSource, TrainTrip } from "../domains/travel/trains";

/**
 * iRail (lot 20, paquet « Pratique ») : gares, trajets et perturbations de la
 * SNCB. API ouverte et gratuite, sans compte ni clé (https://docs.irail.be/) ;
 * elle demande un User-Agent qui dise qui appelle, et au plus 3 requêtes par
 * seconde. Appelée par le serveur seulement, jamais par le navigateur.
 *
 * On n'y envoie que des identifiants de gares. Les réponses sont gardées en
 * mémoire peu de temps (une minute pour les trajets, un jour pour la liste
 * des gares) : recharger Aujourd'hui ne relance pas iRail à chaque fois, et
 * rien n'est écrit en base.
 */
export class IRailUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IRailUnavailableError";
  }
}

export const IRAIL_URL = "https://api.irail.be";
const USER_AGENT = "SYLAS/1.0 (gestion personnelle, auto-hébergée; https://github.com/Alex230523/Sylas)";
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;
const STATIONS_TTL_MS = 24 * 3600_000;
const TRIPS_TTL_MS = 60_000;
const DISTURBANCES_TTL_MS = 5 * 60_000;

export const stationIdSchema = z.string().regex(/^BE\.NMBS\.[0-9]{9}$/, "gare inconnue");

const text = z.union([z.string(), z.number()]).transform(String);
const flag = text.transform((v) => v === "1");
const seconds = text.transform((v) => Number(v) || 0);

const stationsSchema = z.object({
  station: z.array(z.object({ id: z.string(), standardname: z.string().optional(), name: z.string() })),
});

const stopSchema = z.object({
  station: z.string().optional(),
  time: text,
  delay: seconds.optional(),
  platform: text.optional(),
  canceled: flag.optional(),
  vehicle: text.optional(),
  direction: z.object({ name: z.string() }).optional(),
});

const connectionsSchema = z.object({
  connection: z
    .array(
      z.object({
        departure: stopSchema,
        arrival: stopSchema,
        duration: seconds,
        vias: z.object({ number: text.transform(Number) }).optional(),
      }),
    )
    .default([]),
});

const disturbancesSchema = z.object({
  disturbance: z
    .array(z.object({ title: z.string(), description: z.string().default(""), link: z.string().optional(), timestamp: text }))
    .default([]),
});

/** Heure Unix d'iRail (en secondes) → ISO ; vide si illisible. */
function isoOf(unix: string): string {
  const n = Number(unix);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : "";
}

/** « BE.NMBS.IC1832 » → « IC 1832 ». */
export function trainLabel(vehicle: string | undefined): string | null {
  if (!vehicle) return null;
  const short = vehicle.replace(/^BE\.NMBS\./, "");
  const match = /^([A-Z]+)(\d+)$/.exec(short);
  return match ? `${match[1]} ${match[2]}` : short || null;
}

export function parseTrips(raw: unknown): TrainTrip[] {
  const parsed = connectionsSchema.safeParse(raw);
  if (!parsed.success) throw new IRailUnavailableError("réponse d'iRail mal formée");
  return parsed.data.connection
    .map((c) => ({
      departure: isoOf(c.departure.time),
      departureDelay: Math.round((c.departure.delay ?? 0) / 60),
      departurePlatform: c.departure.platform?.trim() || null,
      arrival: isoOf(c.arrival.time),
      arrivalDelay: Math.round((c.arrival.delay ?? 0) / 60),
      durationMinutes: Math.round(c.duration / 60),
      transfers: c.vias?.number ?? 0,
      canceled: Boolean(c.departure.canceled || c.arrival.canceled),
      train: trainLabel(c.departure.vehicle),
      direction: c.departure.direction?.name ?? null,
    }))
    .filter((t) => t.departure && t.arrival);
}

export function parseDisturbances(raw: unknown): Disturbance[] {
  const parsed = disturbancesSchema.safeParse(raw);
  if (!parsed.success) throw new IRailUnavailableError("réponse d'iRail mal formée");
  return parsed.data.disturbance.map((d) => ({
    title: d.title.trim().slice(0, 300),
    description: d.description.trim().slice(0, 2000),
    link: d.link && /^https:\/\//.test(d.link) ? d.link : null,
    at: isoOf(d.timestamp),
  }));
}

/** iRail attend la date et l'heure belges : « 171226 » et « 1350 » (le serveur tourne en UTC). */
export function brusselsDateTime(at: Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("fr-BE", {
      timeZone: "Europe/Brussels",
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.day}${parts.month}${parts.year}`, time: `${parts.hour}${parts.minute}` };
}

type CacheEntry = { at: number; value: unknown };

export function createIRailClient(options: { baseUrl?: string; fetch?: typeof fetch; now?: () => number } = {}): TrainSource {
  const base = (options.baseUrl ?? IRAIL_URL).replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const cache = new Map<string, CacheEntry>();

  async function get(path: string, params: Record<string, string>, ttl: number): Promise<unknown> {
    const url = new URL(`${base}${path}`);
    url.search = new URLSearchParams({ ...params, format: "json", lang: "fr" }).toString();
    const key = url.href;
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttl) return hit.value;
    let response: Response;
    try {
      response = await doFetch(url, {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
    } catch {
      throw new IRailUnavailableError("iRail ne répond pas (réseau)");
    }
    // 404 : iRail n'a trouvé aucun trajet (gare fermée, horaire vide) ; ce n'est pas une panne.
    if (response.status === 404) return null;
    if (!response.ok) throw new IRailUnavailableError(`iRail a répondu HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > MAX_BYTES) throw new IRailUnavailableError("réponse d'iRail trop grande");
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      throw new IRailUnavailableError("réponse d'iRail illisible");
    }
    cache.set(key, { at: now(), value });
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    return value;
  }

  return {
    async stations() {
      const parsed = stationsSchema.safeParse(await get("/stations/", {}, STATIONS_TTL_MS));
      if (!parsed.success) throw new IRailUnavailableError("liste des gares illisible");
      return parsed.data.station
        .filter((s) => stationIdSchema.safeParse(s.id).success)
        .map((s) => ({ id: s.id, name: s.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    },
    async trips(fromId, toId, { results = 3, arriveBy } = {}) {
      const raw = await get(
        "/connections/",
        {
          from: stationIdSchema.parse(fromId),
          to: stationIdSchema.parse(toId),
          results: String(Math.min(Math.max(results, 1), 6)),
          ...(arriveBy ? { ...brusselsDateTime(arriveBy), timesel: "arrival" } : {}),
        },
        TRIPS_TTL_MS,
      );
      return raw === null ? [] : parseTrips(raw);
    },
    async disturbances() {
      const raw = await get("/disturbances/", {}, DISTURBANCES_TTL_MS);
      return raw === null ? [] : parseDisturbances(raw);
    },
  };
}
