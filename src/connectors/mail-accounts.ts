import { mailFailure } from "./mail-failure";
import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Pool } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { mailAccountConfigSchema, type MailAccountConfig } from "../domains/mail/mailbox";
import { createGmailApi } from "./google/gmail-api";
import { createGraphApi } from "./microsoft/graph-api";
import {
  consumeAuthorization,
  exchangeCode,
  isMailProvider,
  readOAuthApp,
  startAuthorization,
  type MailOAuthProvider,
  type OAuthEndpoints,
  type OAuthSecrets,
  type PendingAuthorization,
} from "./oauth";
import { getConnector, requestSync, saveConnector, setConnectorEnabled } from "./store";

/**
 * Branchement des boîtes mail depuis Réglages › Mails (ADR 0018) :
 * aller-retour OAuth chez Google ou Microsoft, vérification de l'adresse,
 * puis connecteur créé (ou reconnecté) et première synchronisation demandée.
 * Les jetons sont chiffrés par saveConnector ; l'audit ne note jamais l'adresse
 * ni un jeton, seulement le fournisseur et le connecteur.
 */
export const MAIL_KINDS: Record<MailOAuthProvider, string> = { google: "gmail", microsoft: "outlook-graph" };

/** Nombre de jours de mails déjà reçus que l'IA trie au premier import (le reste n'est qu'archivé). */
export const INITIAL_TRIAGE_DAYS = 7;

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(60);

export const mailConnectSchema = z.object({
  provider: z.enum(["google", "microsoft"]),
  label: z.string().trim().min(1).max(80),
  contextId: slug.nullable(),
  /** Reconnexion d'un compte existant (jetons expirés ou révoqués). */
  connectorId: slug.nullish(),
});

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export type MailConnectDeps = {
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
  gmailBaseUrl?: string;
  graphBaseUrl?: string;
  now?: Date;
};

export async function startMailConnection(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof mailConnectSchema>,
  redirectUri: string,
  deps: Pick<MailConnectDeps, "endpoints" | "now"> = {},
): Promise<{ authorizeUrl: string }> {
  const data = mailConnectSchema.parse(input);
  if (data.connectorId) {
    const existing = await getConnector(pool, data.connectorId);
    if (!existing || existing.kind !== MAIL_KINDS[data.provider]) throw new AppError("NOT_FOUND", "compte introuvable");
  }
  return startAuthorization(pool, keyring, {
    provider: data.provider,
    account: { label: data.label, contextId: data.contextId, connectorId: data.connectorId ?? null },
    redirectUri,
    endpoints: deps.endpoints,
    now: deps.now,
  });
}

function addressSlug(address: string): string {
  return address
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
}

/** Adresse du compte autorisé, lue chez le fournisseur avec le jeton tout neuf. */
async function accountAddress(provider: MailOAuthProvider, secrets: OAuthSecrets, deps: MailConnectDeps): Promise<string> {
  const getToken = async () => secrets.accessToken!;
  if (provider === "google") {
    const gmail = createGmailApi({ baseUrl: deps.gmailBaseUrl, fetch: deps.fetch, getToken });
    return (await gmail.profile()).emailAddress.toLowerCase();
  }
  const graph = createGraphApi({ baseUrl: deps.graphBaseUrl, fetch: deps.fetch, getToken });
  return (await graph.me()).address;
}

/** Retour du fournisseur (GET /api/mail/oauth/retour) : jetons, adresse, connecteur. */
export async function finishMailConnection(
  pool: Pool,
  keyring: Keyring,
  input: { state: string | null; code: string | null; error: string | null },
  options: { redirectUri: string; actor: Actor; meta?: Meta; deps?: MailConnectDeps },
): Promise<{ connectorId: string; created: boolean }> {
  const now = options.deps?.now ?? new Date();
  if (!input.state) throw new AppError("INVALID_INPUT", "retour d'autorisation invalide");
  const pending = await consumeAuthorization(pool, keyring, input.state, now);
  return completeMailConnection(pool, keyring, pending, input, options);
}

/**
 * Suite du retour, une fois la demande consommée : le retour Google est commun
 * aux mails, à l'agenda et aux contacts (src/connectors/oauth-return.ts), qui
 * consomme la demande une seule fois puis passe la main selon son usage.
 */
export async function completeMailConnection(
  pool: Pool,
  keyring: Keyring,
  pending: PendingAuthorization,
  input: { code: string | null; error: string | null },
  options: { redirectUri: string; actor: Actor; meta?: Meta; deps?: MailConnectDeps },
): Promise<{ connectorId: string; created: boolean }> {
  const deps = options.deps ?? {};
  const now = deps.now ?? new Date();
  const provider = pending.provider;
  if (pending.account.purpose !== "mail")
    throw new AppError("INVALID_INPUT", "retour d'autorisation inattendu : recommence depuis Réglages › Mails");
  // Un retour d'autorisation d'un autre fournisseur (Strava) ne branche jamais une boîte mail.
  if (!isMailProvider(provider))
    throw new AppError("INVALID_INPUT", "retour d'autorisation inattendu : recommence depuis Réglages › Mails");
  if (input.error || !input.code) {
    throw new AppError("INVALID_INPUT", input.error === "access_denied" ? "accès refusé chez le fournisseur" : "autorisation interrompue");
  }
  const app = await readOAuthApp(pool, keyring, provider).catch((e: unknown) => {
    throw mailFailure(provider, "application", e);
  });
  const secrets = await exchangeCode({
    provider,
    app,
    code: input.code,
    codeVerifier: pending.codeVerifier,
    redirectUri: options.redirectUri,
    endpoints: deps.endpoints,
    fetch: deps.fetch,
    now,
  }).catch((e: unknown) => {
    throw mailFailure(provider, "autorisation", e);
  });
  const address = await accountAddress(provider, secrets, deps).catch((e: unknown) => {
    throw mailFailure(provider, "profil", e);
  });
  const kind = MAIL_KINDS[provider];

  return withTransaction(pool, async (client) => {
    const existing = pending.account.connectorId
      ? await getConnector(client, pending.account.connectorId)
      : (
          await client.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = $1 AND lower(config->>'address') = $2`, [
            kind,
            address,
          ])
        ).rows[0];
    const existingRow = existing ? await getConnector(client, existing.id) : undefined;
    if (existingRow && String(existingRow.config.address ?? "").toLowerCase() !== address) {
      throw new AppError("CONFLICT", "ce compte est relié à une autre adresse : sélectionne la boîte d’origine");
    }
    const id = existingRow?.id ?? `mail-${addressSlug(address)}`;
    const previous = existingRow ? mailAccountConfigSchema.safeParse(existingRow.config) : null;
    const config: MailAccountConfig = previous?.success
      ? { ...previous.data, provider, address }
      : mailAccountConfigSchema.parse({
          provider,
          address,
          triageFrom: new Date(now.getTime() - INITIAL_TRIAGE_DAYS * 86_400_000).toISOString(),
        });
    await saveConnector(client, keyring, {
      id,
      kind,
      label: existingRow ? existingRow.label : pending.account.label,
      contextId: existingRow ? existingRow.context_id : pending.account.contextId,
      config,
      secrets,
      syncIntervalMinutes: 5,
    });
    await client.query(`UPDATE connectors SET status = 'never', last_error = NULL, consecutive_failures = 0 WHERE id = $1`, [id]);
    await setConnectorEnabled(client, id, true, options.actor);
    await requestSync(client, id, options.actor);
    await audit(client, {
      actor: options.actor,
      action: "mail.account_connected",
      target: id,
      details: { provider, reconnected: Boolean(existingRow) },
      ...options.meta,
    });
    return { connectorId: id, created: !existingRow };
  }).catch((e: unknown) => {
    throw mailFailure(provider, "enregistrement", e);
  });
}

export const mailAccountPatchSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    contextId: slug.nullable().optional(),
    triage: z.boolean().optional(),
    archiveSinceMonths: z.number().int().min(1).max(600).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "rien à modifier");

export async function updateMailAccount(
  pool: Pool,
  connectorId: string,
  patch: z.input<typeof mailAccountPatchSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const data = mailAccountPatchSchema.parse(patch);
  await withTransaction(pool, async (client) => {
    const row = await getConnector(client, connectorId);
    if (!row || !Object.values(MAIL_KINDS).includes(row.kind)) throw new AppError("NOT_FOUND");
    const config = mailAccountConfigSchema.parse({
      ...row.config,
      ...(data.triage === undefined ? {} : { triage: data.triage }),
      ...(data.archiveSinceMonths === undefined ? {} : { archiveSinceMonths: data.archiveSinceMonths }),
    });
    await client.query(
      `UPDATE connectors SET label = coalesce($2, label), context_id = CASE WHEN $3 THEN $4 ELSE context_id END, config = $5 WHERE id = $1`,
      [connectorId, data.label ?? null, data.contextId !== undefined, data.contextId ?? null, JSON.stringify(config)],
    );
    await audit(client, { actor, action: "mail.account_updated", target: connectorId, details: { fields: Object.keys(data) }, ...meta });
  });
}

/** Débranche un compte : jetons effacés, synchronisation arrêtée ; l'archive locale reste. */
export async function disconnectMailAccount(pool: Pool, connectorId: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(pool, async (client) => {
    const row = await getConnector(client, connectorId);
    if (!row || !Object.values(MAIL_KINDS).includes(row.kind)) throw new AppError("NOT_FOUND");
    await client.query(
      `UPDATE connectors SET enabled = false, secrets_encrypted = NULL, status = 'never', last_error = NULL, sync_requested_at = NULL WHERE id = $1`,
      [connectorId],
    );
    await client.query(`UPDATE mail_outbox SET status = 'cancelled', done_at = now() WHERE connector_id = $1 AND status = 'pending'`, [
      connectorId,
    ]);
    await audit(client, { actor, action: "mail.account_disconnected", target: connectorId, ...meta });
  });
}
