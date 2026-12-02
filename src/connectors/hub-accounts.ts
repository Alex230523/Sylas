import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { API_KEY_PATTERN } from "../../packages/contrat-sylas/contrat";
import { HUB_APPS } from "../domains/hub/requests";
import { createBearerFetch } from "./http-json";
import { GITHUB_API, githubConfigSchema } from "./github";
import { createContractClient } from "./sylas-contract/client";
import { appUrlSchema } from "./sylas-contract";
import { requestSync, saveConnector, setConnectorEnabled } from "./store";
import { ConnectorAuthError } from "./types";

/**
 * Branchement des applications au méga hub et de GitHub (Réglages › Méga hub).
 * Comme pour l'agenda : SYLAS ESSAIE l'adresse et la clé avant d'enregistrer
 * quoi que ce soit ; une clé refusée n'est jamais gardée. L'audit ne contient
 * jamais de clé ni de jeton.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export const appConnectSchema = z.object({
  baseUrl: appUrlSchema,
  apiKey: z.string().trim().regex(API_KEY_PATTERN, "clé SYLAS invalide : elle commence par sylas_app_"),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
});

export async function connectApp(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof appConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  deps: { fetch?: typeof fetch } = {},
): Promise<{ connectorId: string; appName: string }> {
  const data = appConnectSchema.parse(input);
  const baseUrl = new URL(data.baseUrl).origin;
  let info;
  try {
    info = await createContractClient({ baseUrl, apiKey: data.apiKey, fetch: deps.fetch, signal: AbortSignal.timeout(20_000) }).info();
  } catch (error) {
    if (error instanceof ConnectorAuthError) throw new AppError("INVALID_INPUT", "clé refusée par l'application");
    throw new AppError(
      "INVALID_INPUT",
      `l'application ne répond pas au contrat SYLAS : ${error instanceof Error ? error.message : "erreur"}`,
    );
  }
  const connectorId = `app-${info.app.id}`;
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: connectorId,
      kind: "sylas-contract",
      label: info.app.name,
      contextId: data.contextId === undefined ? (HUB_APPS[info.app.id]?.contextId ?? null) : data.contextId,
      config: { baseUrl, appId: info.app.id, appUrl: info.app.url, capabilities: info.capabilities },
      secrets: { apiKey: data.apiKey },
      syncIntervalMinutes: 5,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`, [
      connectorId,
    ]);
    await setConnectorEnabled(client, connectorId, true, actor);
    await requestSync(client, connectorId, actor);
    await audit(client, { actor, action: "hub.app_connected", target: connectorId, details: { capabilities: info.capabilities }, ...meta });
  });
  return { connectorId, appName: info.app.name };
}

export const githubConnectSchema = z.object({
  token: z.string().trim().min(20).max(300),
  repos: githubConfigSchema.shape.repos,
});

export const GITHUB_CONNECTOR_ID = "github";

export async function connectGithub(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof githubConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  deps: { fetch?: typeof fetch; baseUrl?: string } = {},
): Promise<{ repos: number }> {
  const data = githubConnectSchema.parse(input);
  const request = createBearerFetch({
    baseUrl: deps.baseUrl ?? GITHUB_API,
    service: "GitHub",
    fetch: deps.fetch,
    getToken: async () => data.token,
    maxAttempts: 2,
  });
  for (const repo of data.repos) {
    let status: number;
    try {
      status = (await request(`/repos/${repo}`, { headers: { accept: "application/vnd.github+json" } })).status;
    } catch (error) {
      if (error instanceof ConnectorAuthError) throw new AppError("INVALID_INPUT", "jeton GitHub refusé");
      throw new AppError("UNAVAILABLE", "GitHub ne répond pas pour le moment");
    }
    if (status === 404) throw new AppError("INVALID_INPUT", `dépôt introuvable ou non autorisé pour ce jeton : ${repo}`);
  }
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: GITHUB_CONNECTOR_ID,
      kind: "github",
      label: "GitHub",
      config: { repos: data.repos },
      secrets: { token: data.token },
      syncIntervalMinutes: 30,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [
      GITHUB_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, GITHUB_CONNECTOR_ID, true, actor);
    await requestSync(client, GITHUB_CONNECTOR_ID, actor);
    await audit(client, {
      actor,
      action: "hub.github_connected",
      target: GITHUB_CONNECTOR_ID,
      details: { repos: data.repos.length },
      ...meta,
    });
  });
  return { repos: data.repos.length };
}
