import { z } from "zod";
import { replaceSnapshot } from "../domains/home/entities";
import { createHomeAssistantApi, HomeAssistantAuthError, type HomeAssistantApi } from "./home-assistant/api";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Home Assistant » (lot 9, ADR 0035) — Home Assistant tourne sur
 * le NAS (profil Docker « maison »), joignable par le réseau Docker.
 *
 * `sync` (toutes les 5 minutes, et tout de suite après une action) relit
 * l'état des appareils et leurs pièces, et remplace la copie de SYLAS
 * (`home_entities`). Les actions ne passent pas par ici : elles partent de
 * `home-accounts.ts`, sur un clic d'Alex ou une règle qu'il a validée.
 *
 * Accès : un jeton d'accès longue durée créé dans le profil d'un utilisateur
 * de Home Assistant, chiffré en base. `baseUrl` : l'adresse sur le réseau
 * Docker (http://homeassistant:8123) ; `publicUrl` : celle qu'Alex ouvre dans
 * son navigateur (https://<domaine>:8040).
 */
export const homeAssistantConfigSchema = z.object({
  baseUrl: z.url().max(300),
  publicUrl: z.url().max(300).nullable().default(null),
  version: z.string().max(40).nullable().default(null),
});
export const homeAssistantSecretsSchema = z.object({ token: z.string().trim().min(20).max(1000) });

type Config = z.infer<typeof homeAssistantConfigSchema>;
type Secrets = z.infer<typeof homeAssistantSecretsSchema>;
export type HomeAssistantFactory = (config: { baseUrl: string; token: string }, signal?: AbortSignal) => HomeAssistantApi;

export const defaultHomeAssistantFactory: HomeAssistantFactory = (config, signal) => createHomeAssistantApi({ ...config, signal });

export function homeAssistantConnector(create: HomeAssistantFactory = defaultHomeAssistantFactory): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "home-assistant",
    module: "maison-streameo",
    label: "Home Assistant",
    description: "Maison connectée : état des appareils par pièce, scènes ; actions sur un clic d'Alex ou une règle validée.",
    configSchema: homeAssistantConfigSchema,
    secretsSchema: homeAssistantSecretsSchema,
    defaultIntervalMinutes: 5,

    async sync(ctx) {
      const api = create({ baseUrl: ctx.config.baseUrl, token: ctx.secrets.token }, ctx.signal);
      try {
        const [states, areas] = [await api.states(), await api.areas()];
        const result = await replaceSnapshot(ctx.client, states, areas, `connector:${ctx.connectorId}`);
        ctx.logger.info("maison relue", { entities: result.entities, removed: result.removed });
        return { counts: { updated: result.entities } };
      } catch (error) {
        if (error instanceof HomeAssistantAuthError) throw new ConnectorAuthError(error.message);
        throw error;
      }
    },
  };
}

export const homeAssistant = homeAssistantConnector();
