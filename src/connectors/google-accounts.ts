import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { syncCalendarList } from "../domains/calendar/calendars";
import { CalendarAuthError } from "../domains/calendar/remote";
import { createCalDavRemote } from "./caldav/remote";
import { googleCalDavUrl, type GoogleRemoteFactory } from "./google-caldav";
import {
  exchangeCode,
  GOOGLE_SCOPES,
  hasGrantedScope,
  readOAuthApp,
  startAuthorization,
  type OAuthEndpoints,
  type OAuthSecrets,
  type PendingAuthorization,
} from "./oauth";
import { getConnector, requestSync, saveConnector, setConnectorEnabled } from "./store";

/**
 * Branchement d'un agenda Google depuis Réglages › Agenda (lot 20).
 *
 * Aller-retour OAuth chez Google avec la même application que Gmail et le même
 * retour (/api/mail/oauth/retour, déjà déclaré dans Google Cloud), mais avec
 * la seule portée de l'agenda. Au retour, SYLAS lit l'adresse du compte,
 * ESSAIE l'agenda (liste des calendriers) avant d'enregistrer quoi que ce
 * soit, puis crée (ou reconnecte) le connecteur `gcal-<adresse>`. L'audit note
 * le connecteur et le nombre de calendriers, jamais l'adresse ni un jeton.
 */
const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(60);

export const googleCalendarConnectSchema = z.object({
  contextId: slug.nullable().default(null),
  /** Reconnexion d'un agenda existant (accès révoqué ou expiré). */
  connectorId: slug.nullish(),
});

export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar";
const TEST_TIMEOUT_MS = 25_000;

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export type GoogleConnectDeps = {
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
  now?: Date;
  userinfoUrl?: string;
  serverUrl?: string;
  createRemote?: GoogleRemoteFactory;
};

export async function startGoogleCalendarConnection(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof googleCalendarConnectSchema>,
  redirectUri: string,
  deps: Pick<GoogleConnectDeps, "endpoints" | "now"> = {},
): Promise<{ authorizeUrl: string }> {
  const data = googleCalendarConnectSchema.parse(input);
  if (data.connectorId) {
    const existing = await getConnector(pool, data.connectorId);
    if (existing?.kind !== "google-caldav") throw new AppError("NOT_FOUND", "agenda introuvable");
  }
  return startAuthorization(pool, keyring, {
    provider: "google",
    account: { label: "Google Agenda", contextId: data.contextId, connectorId: data.connectorId ?? null, purpose: "calendar" },
    redirectUri,
    endpoints: deps.endpoints,
    now: deps.now,
    scopes: GOOGLE_SCOPES.calendar,
  });
}

/** Identifiant de connecteur tiré de l'adresse (lettres, chiffres et tirets). */
export function googleConnectorId(prefix: "gcal" | "gcontacts", address: string): string {
  const base = address
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return `${prefix}-${base}`;
}

/** Adresse du compte autorisé (portée userinfo.email), lue avec le jeton tout neuf. */
async function googleAddress(secrets: OAuthSecrets, deps: GoogleConnectDeps): Promise<string> {
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(deps.userinfoUrl ?? GOOGLE_USERINFO_URL, {
      headers: { authorization: `Bearer ${secrets.accessToken}`, accept: "application/json" },
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
  } catch {
    throw new AppError("UNAVAILABLE", "Google ne répond pas pour le moment : réessaie dans quelques minutes");
  }
  const data = z.object({ email: z.email() }).safeParse(await response.json().catch(() => null));
  if (!response.ok || !data.success) throw new AppError("UNAVAILABLE", "adresse du compte Google illisible : recommence");
  return data.data.email.toLowerCase();
}

/** Suite du retour de Google pour un agenda (demande déjà consommée par oauth-return.ts). */
export async function completeGoogleCalendarConnection(
  pool: Pool,
  keyring: Keyring,
  pending: PendingAuthorization,
  input: { code: string | null; error: string | null },
  options: { redirectUri: string; actor: Actor; meta?: Meta; deps?: GoogleConnectDeps },
): Promise<{ connectorId: string; calendars: number }> {
  const deps = options.deps ?? {};
  const now = deps.now ?? new Date();
  if (pending.provider !== "google" || pending.account.purpose !== "calendar")
    throw new AppError("INVALID_INPUT", "retour d'autorisation inattendu : recommence depuis Réglages › Agenda");
  if (input.error || !input.code) {
    throw new AppError("INVALID_INPUT", input.error === "access_denied" ? "accès refusé chez Google" : "autorisation interrompue");
  }
  const app = await readOAuthApp(pool, keyring, "google");
  const secrets = await exchangeCode({
    provider: "google",
    app,
    code: input.code,
    codeVerifier: pending.codeVerifier,
    redirectUri: options.redirectUri,
    endpoints: deps.endpoints,
    fetch: deps.fetch,
    now,
  });
  // L'écran de Google laisse décocher chaque accès : sans l'agenda, inutile d'aller plus loin.
  if (hasGrantedScope(secrets.grantedScope, CALENDAR_SCOPE) === false) {
    throw new AppError("INVALID_INPUT", "Google n'a pas donné l'accès à l'agenda : recommence et laisse la case de l'agenda cochée");
  }
  const address = await googleAddress(secrets, deps);
  const serverUrl = deps.serverUrl ?? googleCalDavUrl(address);
  let calendars;
  try {
    const remote = await (deps.createRemote ?? createCalDavRemote)(
      { serverUrl, accessToken: secrets.accessToken! },
      AbortSignal.timeout(TEST_TIMEOUT_MS),
    );
    calendars = await remote.listCalendars();
  } catch (error) {
    if (error instanceof CalendarAuthError) {
      throw new AppError(
        "INVALID_INPUT",
        "Google refuse l'accès à l'agenda : active l'API CalDAV dans Google Cloud (runbook « brancher Google Agenda »), puis recommence",
      );
    }
    throw new AppError("UNAVAILABLE", "Google Agenda ne répond pas pour le moment : réessaie dans quelques minutes");
  }

  return withTransaction(pool, async (client) => {
    const existing = pending.account.connectorId
      ? await getConnector(client, pending.account.connectorId)
      : (
          await client.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = 'google-caldav' AND lower(config->>'address') = $1`, [
            address,
          ])
        ).rows[0];
    const row = existing ? await getConnector(client, existing.id) : undefined;
    if (row && String(row.config.address ?? "").toLowerCase() !== address) {
      throw new AppError("CONFLICT", `cet agenda est relié à un autre compte : autorise ${String(row.config.address)}`);
    }
    const id = row?.id ?? googleConnectorId("gcal", address);
    await saveConnector(client, keyring, {
      id,
      kind: "google-caldav",
      label: row ? row.label : `Google Agenda (${address})`.slice(0, 80),
      contextId: row ? row.context_id : pending.account.contextId,
      config: { address, serverUrl },
      secrets,
      syncIntervalMinutes: 10,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [id]);
    await syncCalendarList(client, id, calendars, {
      writable: true,
      contextId: row ? row.context_id : pending.account.contextId,
      actor: options.actor,
    });
    await setConnectorEnabled(client, id, true, options.actor);
    await requestSync(client, id, options.actor);
    await audit(client, {
      actor: options.actor,
      action: "calendar.account_connected",
      target: id,
      details: { provider: "google", calendars: calendars.length, reconnected: Boolean(row) },
      ...options.meta,
    });
    return { connectorId: id, calendars: calendars.length };
  });
}
