import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { createGarminClient, GARMIN_API } from "./garmin";
import { requestSync, saveConnector, setConnectorEnabled } from "./store";
import { ConnectorAuthError } from "./types";

/**
 * Branchement de Garmin depuis Réglages › Sport (lot 20) : Alex colle la clé
 * de l'API personnelle qu'il a créée dans Garmin Connect. SYLAS l'essaie
 * (demande d'un jeton) avant de la garder, chiffrée, avec le jeton obtenu :
 * une seule requête, l'API étant parcimonieuse. L'audit ne note jamais la clé.
 */
export const GARMIN_CONNECTOR_ID = "garmin";

export const garminConnectSchema = z.object({ apiKey: z.string().trim().min(10).max(500) });

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function connectGarmin(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof garminConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  deps: { apiUrl?: string; fetch?: typeof fetch; now?: () => Date } = {},
): Promise<{ connected: true }> {
  const data = garminConnectSchema.parse(input);
  const apiUrl = deps.apiUrl ?? GARMIN_API;
  let token;
  try {
    token = await createGarminClient({ apiUrl }, data.apiKey, deps).token();
  } catch (error) {
    if (error instanceof ConnectorAuthError)
      throw new AppError("INVALID_INPUT", "clé refusée par Garmin : vérifie-la, ou crée une nouvelle clé");
    throw new AppError("UNAVAILABLE", error instanceof Error ? error.message : "Garmin ne répond pas pour le moment");
  }
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: GARMIN_CONNECTOR_ID,
      kind: "garmin",
      label: "Garmin",
      config: { apiUrl },
      secrets: { apiKey: data.apiKey, accessToken: token.token, accessTokenExpiresAt: token.expiresAt.toISOString() },
      syncIntervalMinutes: 360,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0, cursor = NULL WHERE id = $1`, [
      GARMIN_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, GARMIN_CONNECTOR_ID, true, actor);
    await requestSync(client, GARMIN_CONNECTOR_ID, actor);
    await audit(client, { actor, action: "sport.garmin_connected", target: GARMIN_CONNECTOR_ID, ...meta });
  });
  return { connected: true };
}
