import { z } from "zod";
import { pullCalendars, pushOutbox } from "../domains/calendar/sync";
import { CalendarAuthError, type CalendarRemote } from "../domains/calendar/remote";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { Queryable } from "../lib/db";
import { createCalDavRemote, type CalDavCredentials } from "./caldav/remote";
import { ensureAccessToken, oauthSecretsSchema, readOAuthApp, type OAuthEndpoints, type OAuthSecrets } from "./oauth";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Google Agenda (CalDAV) » — lot 20, paquet Google.
 *
 * Même chemin que l'agenda iCloud (src/connectors/icloud-caldav.ts) : lecture
 * des calendriers et des événements modifiés, envoi de la boîte d'envoi avec
 * contrôle de version (ETag). Seule l'authentification change : un jeton OAuth
 * de Google (portée `calendar`), tiré de la même application OAuth que Gmail
 * (Réglages › Mails) et renouvelé ici, au lieu d'un mot de passe d'application.
 *
 * Un compte Google = un connecteur (`gcal-<adresse>`).
 */
/**
 * Adresse de découverte du compte (principal CalDAV), documentée par Google :
 * https://developers.google.com/workspace/calendar/caldav/v2/guide — le
 * calendrier principal porte l'adresse du compte, les autres sont trouvés depuis là.
 */
export function googleCalDavUrl(address: string): string {
  return `https://apidata.googleusercontent.com/caldav/v2/${encodeURIComponent(address)}/user`;
}

export const googleCalendarConfigSchema = z.object({
  /** Adresse du compte autorisé : affichée, et vérifiée à la reconnexion. */
  address: z.email().max(320),
  serverUrl: z.url(),
});
export type GoogleCalendarConfig = z.infer<typeof googleCalendarConfigSchema>;

export type GoogleRemoteFactory = (credentials: CalDavCredentials, signal?: AbortSignal) => Promise<CalendarRemote>;

export type GoogleCalDavDeps = {
  createRemote?: GoogleRemoteFactory;
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
};

const AUTH_MESSAGE = "accès refusé par Google Agenda : reconnecte le compte dans Réglages › Agenda";

/**
 * Ouvre l'agenda avec un jeton valide. Un refus (401) alors que le jeton
 * semblait encore valide (révoqué, mot de passe changé) : un seul nouvel essai
 * avec un jeton renouvelé, puis le connecteur passe « à réautoriser ».
 */
export async function openGoogleCalendar(
  input: {
    db: Queryable;
    keyring: Keyring;
    config: GoogleCalendarConfig;
    secrets: OAuthSecrets;
    saveSecrets: (secrets: OAuthSecrets) => Promise<void>;
    signal?: AbortSignal;
  },
  deps: GoogleCalDavDeps = {},
): Promise<CalendarRemote> {
  const createRemote = deps.createRemote ?? createCalDavRemote;
  const app = await readOAuthApp(input.db, input.keyring, "google");
  let secrets = input.secrets;
  const attempt = async (force: boolean) => {
    const token = await ensureAccessToken({
      provider: "google",
      app,
      secrets,
      saveSecrets: input.saveSecrets,
      endpoints: deps.endpoints,
      fetch: deps.fetch,
      signal: input.signal,
      force,
    });
    secrets = token.secrets;
    return createRemote({ serverUrl: input.config.serverUrl, accessToken: token.accessToken }, input.signal);
  };
  try {
    return await attempt(false);
  } catch (error) {
    if (!(error instanceof CalendarAuthError)) throw error;
    return attempt(true);
  }
}

async function authGuard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof CalendarAuthError) throw new ConnectorAuthError(AUTH_MESSAGE);
    throw error;
  }
}

export function googleCalDavConnector(deps: GoogleCalDavDeps = {}): ConnectorDefinition<GoogleCalendarConfig, OAuthSecrets> {
  return {
    kind: "google-caldav",
    module: "agenda",
    label: "Google Agenda (CalDAV)",
    description: "Calendriers de Google Agenda, synchronisés dans les deux sens (ajout, modification, suppression).",
    configSchema: googleCalendarConfigSchema,
    secretsSchema: oauthSecretsSchema,
    defaultIntervalMinutes: 10,
    sync: (ctx) =>
      authGuard(async () => {
        const remote = await openGoogleCalendar(
          {
            db: ctx.client,
            keyring: ctx.keyring,
            config: ctx.config,
            secrets: ctx.secrets,
            saveSecrets: ctx.saveSecrets,
            signal: ctx.signal,
          },
          deps,
        );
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
        const open = () =>
          openGoogleCalendar(
            {
              db: ctx.pool,
              keyring: ctx.keyring,
              config: ctx.config,
              secrets: ctx.secrets,
              saveSecrets: ctx.saveSecrets,
              signal: ctx.signal,
            },
            deps,
          );
        const result = await pushOutbox(ctx.pool, ctx.connectorId, open, { actor: `connector:${ctx.connectorId}`, logger: ctx.logger });
        return { pushed: result.pushed, conflicts: result.conflict };
      }),
  };
}

export const googleCalDav = googleCalDavConnector();
