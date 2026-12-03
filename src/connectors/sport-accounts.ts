import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import {
  consumeAuthorization,
  exchangeCode,
  oauthAppSchema,
  oauthSecretsSchema,
  readOAuthApp,
  saveOAuthApp,
  startAuthorization,
  type OAuthEndpoints,
} from "./oauth";
import { getConnector, readSecrets, requestSync, saveConnector, setConnectorEnabled, type ConnectorRow } from "./store";
import { createStravaApi, revokeStravaToken, stravaApiBases } from "./strava/api";
import type { StravaConfig } from "./strava";

/**
 * Branchement de Strava depuis Réglages › Sport (ADR 0028) : application
 * Strava d'Alex (identifiant et secret), aller-retour OAuth, connecteur
 * « strava » créé ou rebranché ; débranchement avec révocation chez Strava et
 * cache effacé. L'audit ne note jamais un jeton.
 */
export const STRAVA_CONNECTOR_ID = "strava";

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export type StravaConnectDeps = {
  endpoints?: OAuthEndpoints;
  apiBases?: string[];
  revokeUrl?: string;
  fetch?: typeof fetch;
  now?: Date;
};

export const stravaAppInputSchema = z.object({
  clientId: z
    .string()
    .trim()
    .regex(/^\d{1,12}$/, "l'identifiant d'une application Strava est un nombre"),
  clientSecret: z.string().trim().min(8).max(200),
});

export async function saveStravaApp(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof stravaAppInputSchema>,
  actor: Actor,
  meta: Meta = {},
) {
  const data = stravaAppInputSchema.parse(input);
  await saveOAuthApp(pool, keyring, oauthAppSchema.parse({ provider: "strava", ...data }), actor, meta);
}

export async function startStravaConnection(
  pool: Pool,
  keyring: Keyring,
  redirectUri: string,
  deps: Pick<StravaConnectDeps, "endpoints" | "now"> = {},
): Promise<{ authorizeUrl: string }> {
  return startAuthorization(pool, keyring, {
    provider: "strava",
    account: { label: "Strava", contextId: null, connectorId: null },
    redirectUri,
    endpoints: deps.endpoints,
    now: deps.now,
  });
}

/** Portées nécessaires : lire les activités. Le profil (matériel) est facultatif. */
export function hasActivityScope(scopes: readonly string[]): boolean {
  return scopes.includes("activity:read_all") || scopes.includes("activity:read");
}

export function parseScopes(raw: string | null): string[] {
  return (raw ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);
}

/** Retour de Strava (GET /api/sport/strava/retour) : jetons, athlète, connecteur. */
export async function finishStravaConnection(
  pool: Pool,
  keyring: Keyring,
  input: { state: string | null; code: string | null; error: string | null; scope: string | null },
  options: { redirectUri: string; actor: Actor; meta?: Meta; deps?: StravaConnectDeps },
): Promise<{ connectorId: string; created: boolean; profile: boolean }> {
  const deps = options.deps ?? {};
  const now = deps.now ?? new Date();
  if (!input.state) throw new AppError("INVALID_INPUT", "retour d'autorisation invalide");
  const pending = await consumeAuthorization(pool, keyring, input.state, now);
  if (pending.provider !== "strava")
    throw new AppError("INVALID_INPUT", "retour d'autorisation inattendu : recommence depuis Réglages › Sport");
  if (input.error || !input.code) {
    throw new AppError("INVALID_INPUT", input.error === "access_denied" ? "accès refusé chez Strava" : "autorisation interrompue");
  }
  const app = await readOAuthApp(pool, keyring, "strava");
  const secrets = await exchangeCode({
    provider: "strava",
    app,
    code: input.code,
    codeVerifier: pending.codeVerifier,
    redirectUri: options.redirectUri,
    endpoints: deps.endpoints,
    fetch: deps.fetch,
    now,
  });
  const scopes = parseScopes(input.scope);
  if (!hasActivityScope(scopes)) {
    await revokeStravaToken({ ...app, token: secrets.refreshToken, url: deps.revokeUrl, fetch: deps.fetch });
    throw new AppError(
      "INVALID_INPUT",
      "SYLAS a besoin de lire tes activités : recommence et laisse cochée « Voir les données de tes activités »",
    );
  }
  const athlete = await createStravaApi({
    baseUrls: deps.apiBases ?? stravaApiBases(now),
    fetch: deps.fetch,
    getToken: async () => secrets.accessToken!,
  }).athlete();

  return withTransaction(pool, async (client) => {
    const existing = await getConnector(client, STRAVA_CONNECTOR_ID);
    const config: StravaConfig = { athleteId: athlete.id, scopes };
    await saveConnector(client, keyring, {
      id: STRAVA_CONNECTOR_ID,
      kind: "strava",
      label: "Strava",
      contextId: null,
      config,
      secrets,
      syncIntervalMinutes: 30,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`, [
      STRAVA_CONNECTOR_ID,
    ]);
    // Un autre athlète que la fois précédente : l'ancien cache n'est pas le sien.
    if (existing && String(existing.config.athleteId ?? "") !== athlete.id) {
      await client.query(`DELETE FROM strava_activities WHERE connector_id = $1`, [STRAVA_CONNECTOR_ID]);
      await client.query(`DELETE FROM strava_gear WHERE connector_id = $1`, [STRAVA_CONNECTOR_ID]);
    }
    await setConnectorEnabled(client, STRAVA_CONNECTOR_ID, true, options.actor);
    await requestSync(client, STRAVA_CONNECTOR_ID, options.actor);
    await audit(client, {
      actor: options.actor,
      action: "sport.strava_connected",
      target: STRAVA_CONNECTOR_ID,
      details: { reconnected: Boolean(existing), profile: scopes.includes("profile:read_all") },
      ...options.meta,
    });
    return { connectorId: STRAVA_CONNECTOR_ID, created: !existing, profile: scopes.includes("profile:read_all") };
  });
}

/**
 * Débranche Strava : accès retiré chez Strava (au mieux), connecteur supprimé
 * avec tout son cache. Les séances d'Apple Santé ne sont pas touchées.
 */
export async function disconnectStrava(
  pool: Pool,
  keyring: Keyring,
  actor: Actor,
  meta: Meta = {},
  deps: StravaConnectDeps = {},
): Promise<{ revoked: boolean }> {
  const row = await getConnector(pool, STRAVA_CONNECTOR_ID);
  if (!row) throw new AppError("NOT_FOUND", "Strava n'est pas branché");
  let revoked = false;
  const secrets = oauthSecretsSchema.safeParse(await readSecrets(pool, keyring, STRAVA_CONNECTOR_ID).catch(() => ({})));
  if (secrets.success) {
    const app = await readOAuthApp(pool, keyring, "strava").catch(() => null);
    if (app) {
      revoked = await revokeStravaToken({
        clientId: app.clientId,
        clientSecret: app.clientSecret,
        token: secrets.data.refreshToken,
        url: deps.revokeUrl,
        fetch: deps.fetch,
      });
    }
  }
  await withTransaction(pool, async (client) => {
    await client.query(`DELETE FROM connectors WHERE id = $1`, [STRAVA_CONNECTOR_ID]);
    await audit(client, { actor, action: "sport.strava_disconnected", target: STRAVA_CONNECTOR_ID, details: { revoked }, ...meta });
  });
  return { revoked };
}

export type StravaStatus = { appConfigured: boolean; clientId: string | null; connector: ConnectorRow | null };

export async function stravaStatus(pool: Pool): Promise<StravaStatus> {
  const [app, connector] = await Promise.all([
    pool.query<{ client_id: string }>(`SELECT client_id FROM oauth_apps WHERE provider = 'strava'`),
    getConnector(pool, STRAVA_CONNECTOR_ID),
  ]);
  const clientId = app.rows[0]?.client_id ?? null;
  return { appConfigured: Boolean(clientId), clientId, connector: connector ?? null };
}
