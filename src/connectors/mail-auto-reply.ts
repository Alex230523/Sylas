import { AppError } from "../lib/errors";
import type { Pool } from "../lib/db";
import type { Keyring } from "../lib/crypto/field-encryption";
import { zonedTimeToInstant } from "../lib/time";
import { createGmailApi } from "./google/gmail-api";
import { createGraphApi } from "./microsoft/graph-api";
import { ensureAccessToken, hasGrantedScope, oauthSecretsSchema, readOAuthApp, type OAuthEndpoints, type OAuthSecrets } from "./oauth";
import { getConnector, readSecrets, writeSecrets } from "./store";
import { ConnectorAuthError } from "./types";

/**
 * Réponse automatique d'une boîte pendant un voyage (lot 9, mode absence,
 * ADR 0035). Posée SEULEMENT pour un plan d'absence validé par Alex, et
 * PROGRAMMÉE sur les dates du voyage : la boîte l'arrête seule au retour.
 *
 * - Gmail : `settings/vacation` (portée gmail.settings.basic) ;
 * - Outlook.com : `mailboxSettings` (portée MailboxSettings.ReadWrite).
 *
 * Une boîte branchée avant le lot 9 n'a pas ces portées : l'appel est refusé
 * (403) et le message demande de la rebrancher dans Réglages › Mails.
 */
export type AutoReplyDeps = {
  gmailBaseUrl?: string;
  graphBaseUrl?: string;
  endpoints?: { google?: OAuthEndpoints; microsoft?: OAuthEndpoints };
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

const SCOPES = {
  google: "https://www.googleapis.com/auth/gmail.settings.basic",
  microsoft: "https://graph.microsoft.com/MailboxSettings.ReadWrite",
} as const;

export const AUTO_REPLY_SUBJECT = "Absent en ce moment";

export class AutoReplyScopeError extends AppError {
  constructor(label: string) {
    super("UNAVAILABLE", `${label} n'autorise pas encore la réponse automatique : rebranche-la dans Réglages › Mails`);
  }
}

type Target = { provider: "google" | "microsoft"; label: string; secrets: OAuthSecrets };

async function target(pool: Pool, keyring: Keyring, connectorId: string): Promise<Target> {
  const row = await getConnector(pool, connectorId);
  if (!row || (row.kind !== "gmail" && row.kind !== "outlook-graph")) throw new AppError("NOT_FOUND", "boîte mail inconnue");
  if (!row.enabled) throw new AppError("UNAVAILABLE", `${row.label} est en pause`);
  const provider = row.kind === "gmail" ? "google" : "microsoft";
  const secrets = oauthSecretsSchema.parse(await readSecrets(pool, keyring, connectorId));
  if (hasGrantedScope(secrets.grantedScope, SCOPES[provider]) === false) throw new AutoReplyScopeError(row.label);
  return { provider, label: row.label, secrets };
}

function tokenGetter(pool: Pool, keyring: Keyring, connectorId: string, t: Target, deps: AutoReplyDeps, signal: AbortSignal) {
  let secrets = t.secrets;
  return async (force: boolean) => {
    const app = await readOAuthApp(pool, keyring, t.provider);
    const result = await ensureAccessToken({
      provider: t.provider,
      app,
      secrets,
      saveSecrets: (s) => writeSecrets(pool, keyring, connectorId, s),
      endpoints: deps.endpoints?.[t.provider],
      fetch: deps.fetch,
      force,
      signal,
    });
    secrets = result.secrets;
    return result.accessToken;
  };
}

async function apply(
  pool: Pool,
  keyring: Keyring,
  connectorId: string,
  settings: { enable: true; startsOn: string; endsOn: string; message: string } | { enable: false },
  deps: AutoReplyDeps,
): Promise<void> {
  const t = await target(pool, keyring, connectorId);
  const signal = AbortSignal.timeout(20_000);
  const common = {
    fetch: deps.fetch,
    sleep: deps.sleep,
    signal,
    getToken: tokenGetter(pool, keyring, connectorId, t, deps, signal),
    maxAttempts: 2,
    authHint: "rebranche la boîte dans Réglages › Mails",
  };
  // Du premier jour 00:00 au dernier jour 23:59, heure de Bruxelles.
  const start = settings.enable ? zonedTimeToInstant(settings.startsOn, "00:00") : undefined;
  const end = settings.enable ? new Date(zonedTimeToInstant(settings.endsOn, "23:59").getTime() + 59_000) : undefined;
  try {
    if (t.provider === "google") {
      await createGmailApi({ ...common, baseUrl: deps.gmailBaseUrl }).setVacation(
        settings.enable
          ? { enable: true, subject: AUTO_REPLY_SUBJECT, body: settings.message, startTime: start!.getTime(), endTime: end!.getTime() }
          : { enable: false },
      );
    } else {
      const escaped = settings.enable
        ? settings.message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")
        : "";
      await createGraphApi({ ...common, baseUrl: deps.graphBaseUrl }).setAutomaticReplies(
        settings.enable ? { enable: true, message: `<p>${escaped}</p>`, start, end } : { enable: false },
      );
    }
  } catch (error) {
    if (error instanceof ConnectorAuthError) throw new AutoReplyScopeError(t.label);
    if (error instanceof AppError) throw error;
    throw new AppError("UNAVAILABLE", `${t.label} ne répond pas pour le moment`);
  }
}

/** Pose la réponse automatique, programmée du premier au dernier jour du voyage. */
export function setAutoReply(
  pool: Pool,
  keyring: Keyring,
  connectorId: string,
  input: { startsOn: string; endsOn: string; message: string },
  deps: AutoReplyDeps = {},
): Promise<void> {
  return apply(pool, keyring, connectorId, { enable: true, ...input }, deps);
}

/** Coupe la réponse automatique (mode absence annulé). */
export function clearAutoReply(pool: Pool, keyring: Keyring, connectorId: string, deps: AutoReplyDeps = {}): Promise<void> {
  return apply(pool, keyring, connectorId, { enable: false }, deps);
}
