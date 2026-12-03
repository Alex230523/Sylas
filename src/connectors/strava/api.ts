import { z } from "zod";
import { ConnectorAuthError } from "../types";
import type { StravaActivity, StravaGear } from "../../domains/sport/strava";

/**
 * Petit client de l'API Strava v3, en LECTURE SEULE (ADR 0028) : le profil
 * (pour les vélos et les chaussures) et les activités récentes. Jeton
 * d'accès dans l'en-tête Authorization, comme Strava l'exige à partir du
 * 1er juin 2027.
 *
 * Adresse : Strava ouvre `https://api-v3.strava.com` le 4 janvier 2027 et
 * retire `https://www.strava.com/api/v3` le 1er juin 2027 (changelog du
 * 1er juin 2026). Entre les deux, SYLAS essaie la nouvelle puis l'ancienne
 * si la nouvelle ne répond pas ; rien à changer à ces dates.
 */
export const STRAVA_OLD_BASE = "https://www.strava.com/api/v3";
export const STRAVA_NEW_BASE = "https://api-v3.strava.com";
export const STRAVA_NEW_BASE_FROM = Date.parse("2027-01-04T00:00:00Z");
export const STRAVA_OLD_BASE_UNTIL = Date.parse("2027-06-01T00:00:00Z");
export const STRAVA_REVOKE_URL = "https://www.strava.com/oauth/revoke";

/** Adresses à essayer, dans l'ordre, à cette date. */
export function stravaApiBases(now = new Date()): string[] {
  const t = now.getTime();
  if (t < STRAVA_NEW_BASE_FROM) return [STRAVA_OLD_BASE];
  if (t < STRAVA_OLD_BASE_UNTIL) return [STRAVA_NEW_BASE, STRAVA_OLD_BASE];
  return [STRAVA_NEW_BASE];
}

const idSchema = z.union([z.number().int().nonnegative(), z.string().regex(/^\d{1,30}$/)]);
const num = z.number().finite().nullish();

const activitySchema = z.object({
  id: idSchema,
  id_str: z
    .string()
    .regex(/^\d{1,30}$/)
    .optional(),
  name: z.string().catch("Activité"),
  sport_type: z.string().optional(),
  type: z.string().optional(),
  start_date: z.string(),
  distance: num,
  moving_time: num,
  total_elevation_gain: num,
  kudos_count: num,
  achievement_count: num,
  gear_id: z.string().max(40).nullish(),
});

const gearSchema = z.object({ id: z.string().min(1).max(40), name: z.string().catch(""), distance: num, retired: z.boolean().optional() });

const athleteSchema = z.object({
  id: idSchema,
  bikes: z.array(gearSchema).nullish(),
  shoes: z.array(gearSchema).nullish(),
});

export type StravaAthlete = { id: string; gear: StravaGear[] };

export type StravaApiDeps = {
  getToken: () => Promise<string>;
  baseUrls?: string[];
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

export class StravaRateLimitError extends Error {
  constructor() {
    super("Strava : trop de requêtes pour le moment (limite de l'API), nouvel essai plus tard");
    this.name = "StravaRateLimitError";
  }
}

const round = (n: number | null | undefined) => (n === null || n === undefined ? null : Math.round(n));

export function toStravaActivity(raw: z.infer<typeof activitySchema>): StravaActivity | null {
  const startedAt = new Date(raw.start_date);
  if (Number.isNaN(startedAt.getTime())) return null;
  return {
    id: raw.id_str ?? String(raw.id),
    name: raw.name.trim().slice(0, 300) || "Activité",
    sportType: (raw.sport_type ?? raw.type ?? "Workout").slice(0, 60),
    startedAt,
    distanceM: round(raw.distance),
    movingSeconds: round(raw.moving_time),
    elevationGainM: round(raw.total_elevation_gain),
    kudos: round(raw.kudos_count),
    achievements: round(raw.achievement_count),
    gearId: raw.gear_id ?? null,
  };
}

export function createStravaApi(deps: StravaApiDeps) {
  const doFetch = deps.fetch ?? fetch;
  const bases = deps.baseUrls?.length ? deps.baseUrls : stravaApiBases();

  async function get(path: string): Promise<unknown> {
    const token = await deps.getToken();
    for (const base of bases) {
      let response: Response;
      try {
        response = await doFetch(`${base}${path}`, {
          headers: { authorization: `Bearer ${token}`, accept: "application/json" },
          signal: deps.signal ?? AbortSignal.timeout(30_000),
        });
      } catch {
        // Adresse pas encore (ou plus) en service, ou réseau coupé : la suivante.
        continue;
      }
      if (response.status === 401) throw new ConnectorAuthError("Strava a refusé l'accès : rebranche Strava dans Réglages › Sport");
      if (response.status === 429) throw new StravaRateLimitError();
      if (!response.ok) throw new Error(`Strava a répondu HTTP ${response.status}`);
      return (await response.json()) as unknown;
    }
    throw new Error("Strava injoignable (erreur réseau)");
  }

  return {
    /** Profil : identifiant et matériel (vélos, chaussures) avec leur compteur. */
    async athlete(): Promise<StravaAthlete> {
      const data = athleteSchema.parse(await get("/athlete"));
      const gear = (kind: "bike" | "shoes", list: z.infer<typeof gearSchema>[] | null | undefined): StravaGear[] =>
        (list ?? [])
          .filter((g) => !g.retired)
          .map((g) => ({ id: g.id, kind, name: g.name.trim() || g.id, distanceM: Math.max(0, Math.round(g.distance ?? 0)) }));
      return { id: String(data.id), gear: [...gear("bike", data.bikes), ...gear("shoes", data.shoes)] };
    },

    /** Activités commencées après `after` (une page de 100 suffit pour 7 jours). */
    async activities(after: Date): Promise<StravaActivity[]> {
      const query = new URLSearchParams({ after: String(Math.floor(after.getTime() / 1000)), per_page: "100", page: "1" });
      const data = z.array(z.unknown()).parse(await get(`/athlete/activities?${query}`));
      return data
        .map((raw) => activitySchema.safeParse(raw))
        .filter((r) => r.success)
        .map((r) => toStravaActivity(r.data))
        .filter((a): a is StravaActivity => a !== null);
    },
  };
}

/**
 * Retire l'accès de SYLAS chez Strava (débranchement). Authentification
 * « Basic » avec l'application, jeton dans le corps. Strava répond 200 même
 * si le jeton n'existe plus : un échec réseau n'empêche pas le débranchement.
 */
export async function revokeStravaToken(input: {
  clientId: string;
  clientSecret: string;
  token: string;
  url?: string;
  fetch?: typeof fetch;
}): Promise<boolean> {
  try {
    const response = await (input.fetch ?? fetch)(input.url ?? STRAVA_REVOKE_URL, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${input.clientId}:${input.clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ token: input.token, token_type_hint: "refresh_token" }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
