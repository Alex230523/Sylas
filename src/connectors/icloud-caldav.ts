import { z } from "zod";
import { pullCalendars, pushOutbox } from "../domains/calendar/sync";
import { CalendarAuthError, type CalendarRemote } from "../domains/calendar/remote";
import { createCalDavRemote, type CalDavCredentials } from "./caldav/remote";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Apple Calendar (iCloud CalDAV) » — agenda dans les deux sens.
 *
 * - `sync` (toutes les 10 minutes, ou « Synchroniser maintenant ») : lit les
 *   calendriers et les événements modifiés (src/domains/calendar/sync.ts) ;
 * - `push` (toutes les 30 secondes et dès qu'Alex change un événement) :
 *   envoie la boîte d'envoi avec contrôle de version (ETag).
 *
 * Accès : identifiant Apple + MOT DE PASSE D'APPLICATION (appleid.apple.com →
 * Connexion et sécurité → Mots de passe d'application), chiffrés en base.
 * Le serveur est modifiable pour un autre service CalDAV (et pour les tests).
 */
export const icloudConfigSchema = z.object({ serverUrl: z.url().default("https://caldav.icloud.com") });
export const icloudSecretsSchema = z.object({
  username: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(200),
});

type Config = z.infer<typeof icloudConfigSchema>;
type Secrets = z.infer<typeof icloudSecretsSchema>;
export type RemoteFactory = (credentials: CalDavCredentials, signal?: AbortSignal) => Promise<CalendarRemote>;

const AUTH_MESSAGE = "identifiants refusés par iCloud : vérifie l'identifiant Apple et le mot de passe d'application";

/** Traduit le refus d'identifiants du module en erreur du cadre des connecteurs (« à réautoriser »). */
async function authGuard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof CalendarAuthError) throw new ConnectorAuthError(AUTH_MESSAGE);
    throw error;
  }
}

/** Fabrique la définition ; les tests y injectent un faux serveur. */
export function icloudCalDavConnector(createRemote: RemoteFactory = createCalDavRemote): ConnectorDefinition<Config, Secrets> {
  const connect = (config: Config, secrets: Secrets, signal?: AbortSignal) =>
    createRemote({ serverUrl: config.serverUrl, username: secrets.username, password: secrets.password }, signal);
  return {
    kind: "icloud-caldav",
    module: "agenda",
    label: "Apple Calendar (iCloud CalDAV)",
    description: "Calendriers d'Apple Calendar, synchronisés dans les deux sens (ajout, modification, suppression).",
    configSchema: icloudConfigSchema,
    secretsSchema: icloudSecretsSchema,
    defaultIntervalMinutes: 10,
    sync: (ctx) =>
      authGuard(async () => {
        const remote = await connect(ctx.config, ctx.secrets, ctx.signal);
        const counts = await pullCalendars(ctx.client, ctx.connectorId, remote, {
          actor: `connector:${ctx.connectorId}`,
          contextId: ctx.contextId,
          logger: ctx.logger,
        });
        if (counts.skipped) ctx.logger.warn("objets d'agenda ignorés", { skipped: counts.skipped });
        return { counts: { created: counts.created, updated: counts.updated + counts.deleted } };
      }),
    push: (ctx) =>
      authGuard(async () => {
        const result = await pushOutbox(ctx.pool, ctx.connectorId, () => connect(ctx.config, ctx.secrets, ctx.signal), {
          actor: `connector:${ctx.connectorId}`,
          logger: ctx.logger,
        });
        return { pushed: result.pushed, conflicts: result.conflict };
      }),
  };
}

export const icloudCalDav = icloudCalDavConnector();
