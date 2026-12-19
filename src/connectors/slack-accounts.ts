import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { slackSecretsSchema } from "./slack";
import { createSlackApi, SLACK_API } from "./slack/api";
import { requestSync, saveConnector, setConnectorEnabled } from "./store";
import { ConnectorAuthError } from "./types";

/**
 * Branchement de Slack depuis Réglages › Messages (lot 20) : Alex colle le jeton
 * utilisateur de l'application interne qu'il a créée (runbook
 * « brancher-slack »). SYLAS l'essaie (auth.test) avant de le garder, chiffré ;
 * l'audit ne note ni le jeton ni l'espace.
 */
export const SLACK_CONNECTOR_ID = "slack";

export const slackConnectSchema = z.object({ token: z.string().trim().pipe(slackSecretsSchema.shape.token) });

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function connectSlack(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof slackConnectSchema>,
  actor: Actor,
  meta: Meta = {},
  deps: { apiUrl?: string; fetch?: typeof fetch } = {},
): Promise<{ team: string }> {
  const data = slackConnectSchema.parse(input);
  const apiUrl = deps.apiUrl ?? SLACK_API;
  let identity;
  try {
    identity = await createSlackApi({ token: data.token, baseUrl: apiUrl, fetch: deps.fetch }).authTest();
  } catch (error) {
    if (error instanceof ConnectorAuthError)
      throw new AppError("INVALID_INPUT", "jeton refusé par Slack : copie le « User OAuth Token » (xoxp-…)");
    throw new AppError("UNAVAILABLE", "Slack ne répond pas pour le moment : réessaie dans quelques minutes");
  }
  if (!identity.url.startsWith("https://")) throw new AppError("UNAVAILABLE", "adresse de l'espace Slack inattendue");
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: SLACK_CONNECTOR_ID,
      kind: "slack",
      label: `Slack (${identity.team})`.slice(0, 80),
      config: { apiUrl, teamUrl: identity.url, team: identity.team, userId: identity.userId },
      secrets: { token: data.token },
      syncIntervalMinutes: 10,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [
      SLACK_CONNECTOR_ID,
    ]);
    await setConnectorEnabled(client, SLACK_CONNECTOR_ID, true, actor);
    await requestSync(client, SLACK_CONNECTOR_ID, actor);
    await audit(client, { actor, action: "slack.connected", target: SLACK_CONNECTOR_ID, ...meta });
  });
  return { team: identity.team };
}
