import { z } from "zod";
import { localDate } from "../lib/time";
import { purgeStravaCache, saveStravaActivities, saveStravaGear, STRAVA_CACHE_DAYS } from "../domains/sport/strava";
import { ensureAccessToken, oauthSecretsSchema, readOAuthApp, type OAuthEndpoints, type OAuthSecrets } from "./oauth";
import { createStravaApi, stravaApiBases } from "./strava/api";
import type { ConnectorDefinition } from "./types";

/**
 * Connecteur Strava (lot 5, ADR 0028) : AFFICHAGE seulement.
 *
 * Toutes les 30 minutes : les activités des 7 derniers jours ; une fois par
 * jour : les compteurs des vélos et des chaussures. Tout va dans le cache
 * Strava (7 jours au plus, purgé ici et chaque heure par le worker), jamais
 * dans un élément, jamais chez Claude (politique de l'API Strava). Le
 * journal durable des séances, lui, vient d'Apple Santé.
 *
 * Environ 50 requêtes par jour : très loin des limites de l'API.
 */
export const stravaConfigSchema = z.object({
  /** Identifiant de l'athlète (nécessaire pour reconnaître le compte au rebranchement). */
  athleteId: z
    .string()
    .regex(/^\d{1,30}$/)
    .nullable()
    .default(null),
  /** Portées accordées par Alex chez Strava. */
  scopes: z.array(z.string().max(40)).max(10).default([]),
});
export type StravaConfig = z.infer<typeof stravaConfigSchema>;

export type StravaDeps = {
  endpoints?: OAuthEndpoints;
  apiBases?: string[];
  fetch?: typeof fetch;
  now?: () => Date;
};

export function stravaConnector(deps: StravaDeps = {}): ConnectorDefinition<StravaConfig, OAuthSecrets> {
  return {
    kind: "strava",
    module: "sport",
    label: "Strava",
    description: "Activités des 7 derniers jours et compteurs du matériel, affichés seulement (cache de 7 jours, jamais chez Claude).",
    configSchema: stravaConfigSchema,
    secretsSchema: oauthSecretsSchema,
    defaultIntervalMinutes: 30,
    async sync(ctx) {
      const now = deps.now?.() ?? new Date();
      const app = await readOAuthApp(ctx.client, ctx.keyring, "strava");
      let secrets = ctx.secrets;
      const api = createStravaApi({
        baseUrls: deps.apiBases ?? stravaApiBases(now),
        fetch: deps.fetch,
        signal: ctx.signal,
        getToken: async () => {
          const result = await ensureAccessToken({
            provider: "strava",
            app,
            secrets,
            saveSecrets: ctx.saveSecrets,
            endpoints: deps.endpoints,
            fetch: deps.fetch,
            now,
            signal: ctx.signal,
          });
          secrets = result.secrets;
          return result.accessToken;
        },
      });
      const activities = await api.activities(new Date(now.getTime() - STRAVA_CACHE_DAYS * 86_400_000));
      // Le nombre d'activités NOUVELLES dans le cache (aucun élément n'est créé).
      const fresh = await saveStravaActivities(ctx.client, ctx.connectorId, activities, now);
      let cursor = ctx.cursor;
      const today = localDate(now);
      if (!cursor || cursor < today) {
        const athlete = await api.athlete();
        await saveStravaGear(ctx.client, ctx.connectorId, athlete.gear, now);
        cursor = today;
      }
      await purgeStravaCache(ctx.client, now);
      return { cursor, counts: { created: fresh } };
    },
  };
}

export const strava = stravaConnector();
