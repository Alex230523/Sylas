import { z } from "zod";
import { localDate } from "../lib/time";
import { applyTripPhotos, ImmichAuthError, tripPhotoWindow, tripsNeedingPhotos, type PhotoRemote } from "../domains/travel/photos";
import { createImmichApi } from "./immich/api";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Immich » (ADR 0030) — Immich tourne sur le NAS (profil Docker
 * « photos »), joignable par le réseau Docker.
 *
 * `sync` (toutes les heures) relit les photos des voyages qui en ont besoin
 * (jamais lus, en cours, ou finis depuis moins de 30 jours et lus il y a plus
 * de 6 heures), cinq voyages par passage. Il ne garde que des métadonnées
 * (jour, GPS, ville, pays) ; les images restent dans Immich.
 *
 * Accès : une clé d'API créée dans Immich (« Paramètres du compte › Clés
 * d'API »), limitée à `asset.read` et `asset.view`, chiffrée en base.
 * `baseUrl` : l'adresse sur le réseau Docker (http://immich-server:2283) ;
 * `publicUrl` : celle qu'Alex ouvre dans son navigateur (lien « Ouvrir dans Immich »).
 */
export const immichConfigSchema = z.object({
  baseUrl: z.url().max(300),
  publicUrl: z.url().max(300).nullable().default(null),
});
export const immichSecretsSchema = z.object({ apiKey: z.string().trim().min(20).max(200) });

type Config = z.infer<typeof immichConfigSchema>;
type Secrets = z.infer<typeof immichSecretsSchema>;
export type ImmichRemoteFactory = (config: { baseUrl: string; apiKey: string }, signal?: AbortSignal) => PhotoRemote;

export const TRIPS_PER_RUN = 5;

export function immichConnector(
  createRemote: ImmichRemoteFactory = (config, signal) => createImmichApi({ ...config, signal }),
  now: () => Date = () => new Date(),
): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "immich",
    module: "voyages",
    label: "Immich",
    description: "Photos des voyages : jours, lieux et pins de la carte, lus dans Immich sur le NAS (les images y restent).",
    configSchema: immichConfigSchema,
    secretsSchema: immichSecretsSchema,
    defaultIntervalMinutes: 60,

    async sync(ctx) {
      const remote = createRemote({ baseUrl: ctx.config.baseUrl, apiKey: ctx.secrets.apiKey }, ctx.signal);
      const trips = await tripsNeedingPhotos(ctx.client, localDate(now()), TRIPS_PER_RUN);
      let updated = 0;
      try {
        for (const trip of trips) {
          const window = tripPhotoWindow(trip.startsOn, trip.endsOn);
          const assets = await remote.assetsTakenBetween(window.from, window.to);
          const result = await applyTripPhotos(ctx.client, trip.id, assets, `connector:${ctx.connectorId}`);
          ctx.logger.info("photos d'un voyage lues", { photos: result.photos, places: result.places });
          updated++;
        }
      } catch (error) {
        if (error instanceof ImmichAuthError) throw new ConnectorAuthError(error.message);
        throw error;
      }
      // Cinq voyages lus : il en reste peut-être d'autres (premier branchement), on revient dans la minute.
      return { counts: { updated }, continueSoon: trips.length === TRIPS_PER_RUN };
    },
  };
}

export const immich = immichConnector();
