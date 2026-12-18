import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { localDaySchema } from "../lib/dates";
import { AppError } from "../lib/errors";
import { localDate } from "../lib/time";
import { withTransaction, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { decryptField, encryptField, sha256, type Keyring } from "../lib/crypto/field-encryption";
import { ConnectorAuthError } from "./types";

/**
 * OAuth 2.0 pour les boîtes mail (Google : Gmail et Workspace ; Microsoft :
 * Outlook.com), ADR 0018.
 *
 * - Alex crée UNE application chez chaque fournisseur et colle son identifiant
 *   et son secret dans Réglages › Mails (oauth_apps, secret chiffré).
 * - Connexion d'un compte : « code d'autorisation » + PKCE (S256) + paramètre
 *   `state` à usage unique (empreinte en base, 10 minutes) contre le CSRF.
 * - Le jeton de rafraîchissement est rangé, chiffré, dans les secrets du
 *   connecteur ; le jeton d'accès (1 heure) aussi, avec sa date de fin.
 *
 * L'adresse de retour (redirect URI) est https://<SYLAS_URL>/api/mail/oauth/retour :
 * le navigateur d'Alex y revient par Tailscale, le fournisseur n'a jamais
 * besoin de joindre SYLAS.
 *
 * Lot 5 : Strava (activités affichées, ADR 0028) passe par le même chemin,
 * avec ses particularités : pas de PKCE (non documenté chez Strava), portées
 * séparées par des virgules, application rangée dans Réglages › Sport et
 * retour sur /api/sport/strava/retour.
 */
export const OAUTH_PROVIDERS = {
  google: {
    label: "Google (Gmail, Workspace)",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // gmail.modify : lire, ranger (libellés) et envoyer ; jamais supprimer définitivement.
    // gmail.settings.basic (lot 9) : la réponse automatique d'un voyage, et rien d'autre des réglages qui compte ici.
    scopes: ["https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.settings.basic"],
    // offline + consent : Google ne donne le jeton de rafraîchissement qu'ainsi.
    extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" } as Record<string, string>,
  },
  microsoft: {
    label: "Microsoft (Outlook.com)",
    authorizeUrl: "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
    scopes: [
      "offline_access",
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.ReadWrite",
      "https://graph.microsoft.com/Mail.Send",
      // Lot 9 : la réponse automatique d'un voyage.
      "https://graph.microsoft.com/MailboxSettings.ReadWrite",
    ],
    extra: { response_mode: "query", prompt: "select_account" } as Record<string, string>,
  },
  strava: {
    label: "Strava",
    authorizeUrl: "https://www.strava.com/oauth/authorize",
    tokenUrl: "https://www.strava.com/oauth/token",
    // Lecture seule : activités (privées comprises) et profil (vélos et chaussures). Jamais d'écriture.
    scopes: ["read", "activity:read_all", "profile:read_all"],
    extra: { approval_prompt: "auto" } as Record<string, string>,
  },
} as const;

export type OAuthProvider = keyof typeof OAUTH_PROVIDERS;

/**
 * Ce qu'une autorisation Google ouvre (lot 20) : une boîte mail, un agenda
 * (CalDAV) ou des contacts (CardDAV). Chaque usage demande SES portées, et
 * rien de plus : brancher un agenda ne donne pas accès aux mails.
 * `userinfo.email` sert seulement à connaître l'adresse du compte autorisé.
 */
export const GOOGLE_SCOPES = {
  mail: OAUTH_PROVIDERS.google.scopes,
  calendar: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/userinfo.email"],
  contacts: ["https://www.googleapis.com/auth/carddav", "https://www.googleapis.com/auth/userinfo.email"],
} as const;
export const OAUTH_PURPOSES = ["mail", "calendar", "contacts"] as const;
export type OAuthPurpose = (typeof OAUTH_PURPOSES)[number];

/**
 * Portées d'une boîte Outlook branchée avant le lot 9. Microsoft refuse un
 * renouvellement qui demande une portée jamais accordée (consentement exigé) :
 * une boîte d'avant le lot 9 se renouvelle donc avec ses portées d'origine, et
 * la réponse automatique lui demande d'être rebranchée.
 */
export const MICROSOFT_LOT2_SCOPES = [
  "offline_access",
  "https://graph.microsoft.com/User.Read",
  "https://graph.microsoft.com/Mail.ReadWrite",
  "https://graph.microsoft.com/Mail.Send",
] as const;

/** Portées demandées au renouvellement Microsoft : celles accordées, sinon celles du lot 2. */
export function microsoftRefreshScope(grantedScope: string | null | undefined): string {
  const granted = (grantedScope ?? "").split(/\s+/).filter(Boolean);
  const scopes = granted.length ? granted : [...MICROSOFT_LOT2_SCOPES];
  if (!scopes.includes("offline_access")) scopes.unshift("offline_access");
  return [...new Set(scopes)].join(" ");
}

/** La portée est-elle accordée ? `null` : on ne sait pas (boîte branchée avant que SYLAS ne la note). */
export function hasGrantedScope(grantedScope: string | null | undefined, scope: string): boolean | null {
  if (!grantedScope) return null;
  const short = scope.replace(/^https:\/\/graph\.microsoft\.com\//, "");
  return grantedScope
    .split(/\s+/)
    .some((s) => s === scope || s === short || s.toLowerCase() === scope.toLowerCase() || s.toLowerCase() === short.toLowerCase());
}
export const OAUTH_PROVIDER_IDS = Object.keys(OAUTH_PROVIDERS) as [OAuthProvider, ...OAuthProvider[]];

/** Fournisseurs des boîtes mail (Réglages › Mails). */
export const MAIL_OAUTH_PROVIDERS = ["google", "microsoft"] as const;
export type MailOAuthProvider = (typeof MAIL_OAUTH_PROVIDERS)[number];

export function isMailProvider(provider: OAuthProvider): provider is MailOAuthProvider {
  return (MAIL_OAUTH_PROVIDERS as readonly string[]).includes(provider);
}

/** Ce qui change d'un fournisseur à l'autre en dehors des adresses. */
const PROVIDER_RULES: Record<OAuthProvider, { pkce: boolean; scopeSeparator: string; settings: string }> = {
  google: { pkce: true, scopeSeparator: " ", settings: "Réglages › Mails" },
  microsoft: { pkce: true, scopeSeparator: " ", settings: "Réglages › Mails" },
  strava: { pkce: false, scopeSeparator: ",", settings: "Réglages › Sport" },
};

/** Adresses des points d'entrée (remplacées par un faux serveur dans les tests). */
export type OAuthEndpoints = { authorizeUrl: string; tokenUrl: string };

export function defaultEndpoints(provider: OAuthProvider): OAuthEndpoints {
  return { authorizeUrl: OAUTH_PROVIDERS[provider].authorizeUrl, tokenUrl: OAUTH_PROVIDERS[provider].tokenUrl };
}

const STATE_TTL_MS = 10 * 60_000;

function secretContext(provider: OAuthProvider): string {
  return `oauth:${provider}:secret`;
}

type Meta = { ipAddress?: string | null; userAgent?: string | null };

// ── Applications OAuth (Réglages › Mails) ───────────────────────────────

/** Application d'un fournisseur, tous fournisseurs confondus (les routes restreignent). */
export const oauthAppSchema = z.object({
  provider: z.enum(OAUTH_PROVIDER_IDS),
  // Strava : un nombre de quelques chiffres ; Google et Microsoft : 8 caractères au moins (schéma de Réglages › Mails).
  clientId: z.string().trim().min(1).max(300),
  // Vide pour une application déjà enregistrée : le secret gardé (chiffré) reste en place.
  clientSecret: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || v.length >= 8, "le secret client fait au moins 8 caractères"),
  // Microsoft : date d'expiration du secret, affichée dans Azure (rappel 30 jours avant).
  secretExpiresOn: localDaySchema.nullish(),
});

/** Réglages › Mails : seulement Google et Microsoft. */
export const oauthAppInputSchema = oauthAppSchema.extend({
  provider: z.enum(MAIL_OAUTH_PROVIDERS),
  clientId: z.string().trim().min(8).max(300),
});

export type OAuthAppStatus<P extends OAuthProvider = OAuthProvider> = {
  provider: P;
  label: string;
  configured: boolean;
  clientId: string | null;
  secretHint: string | null;
  secretExpiresOn: string | null;
};

export async function listOAuthApps<P extends OAuthProvider = MailOAuthProvider>(
  db: Queryable,
  providers: readonly P[] = MAIL_OAUTH_PROVIDERS as unknown as readonly P[],
): Promise<OAuthAppStatus<P>[]> {
  const rows = (
    await db.query<{ provider: OAuthProvider; client_id: string; client_secret_hint: string; secret_expires_on: string | null }>(
      `SELECT provider, client_id, client_secret_hint, secret_expires_on FROM oauth_apps`,
    )
  ).rows;
  return providers.map((provider) => {
    const row = rows.find((r) => r.provider === provider);
    return {
      provider,
      label: OAUTH_PROVIDERS[provider].label,
      configured: Boolean(row),
      clientId: row?.client_id ?? null,
      secretHint: row?.client_secret_hint ?? null,
      secretExpiresOn: row?.secret_expires_on ?? null,
    };
  });
}

export async function saveOAuthApp(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof oauthAppSchema>,
  actor: Actor,
  meta: Meta = {},
  now = new Date(),
): Promise<void> {
  const data = oauthAppSchema.parse(input);
  assertSecretExpiry(data.secretExpiresOn ?? null, now);
  await withTransaction(db, async (client) => {
    if (data.clientSecret === undefined) {
      // Pas de nouveau secret : on garde celui qui est enregistré, seulement pour le même identifiant client.
      const kept = await client.query(`UPDATE oauth_apps SET secret_expires_on = $3 WHERE provider = $1 AND client_id = $2`, [
        data.provider,
        data.clientId,
        data.secretExpiresOn ?? null,
      ]);
      if (kept.rowCount === 0) {
        throw new AppError(
          "INVALID_INPUT",
          "saisis le secret client : il est obligatoire pour une nouvelle application ou un nouvel identifiant",
        );
      }
    } else {
      await client.query(
        `INSERT INTO oauth_apps (provider, client_id, client_secret_encrypted, client_secret_hint, secret_expires_on)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (provider) DO UPDATE SET client_id = EXCLUDED.client_id, client_secret_encrypted = EXCLUDED.client_secret_encrypted,
           client_secret_hint = EXCLUDED.client_secret_hint, secret_expires_on = EXCLUDED.secret_expires_on`,
        [
          data.provider,
          data.clientId,
          encryptField(keyring, data.clientSecret, secretContext(data.provider)),
          data.clientSecret.slice(-4),
          data.secretExpiresOn ?? null,
        ],
      );
    }
    await audit(client, {
      actor,
      action: data.provider === "strava" ? "sport.strava_app_saved" : "mail.oauth_app_saved",
      target: data.provider,
      ...meta,
    });
  });
}

/** Un secret Microsoft vit 24 mois au plus : une fin de validité passée ou lointaine est une faute de frappe. */
const MAX_SECRET_YEARS = 3;

export function assertSecretExpiry(expiresOn: string | null, now = new Date()): void {
  if (expiresOn === null) return;
  const today = localDate(now);
  const latest = `${Number(today.slice(0, 4)) + MAX_SECRET_YEARS}${today.slice(4)}`;
  if (expiresOn < today)
    throw new AppError("INVALID_INPUT", "la fin de validité du secret est déjà passée : crée un nouveau secret dans Azure");
  if (expiresOn > latest) {
    throw new AppError(
      "INVALID_INPUT",
      `la fin de validité du secret doit tomber avant ${MAX_SECRET_YEARS} ans : recopie la date affichée dans Azure`,
    );
  }
}

export type OAuthApp = { clientId: string; clientSecret: string };

/** Identifiants de l'application d'un fournisseur ; erreur claire s'ils manquent. */
export async function readOAuthApp(db: Queryable, keyring: Keyring, provider: OAuthProvider): Promise<OAuthApp> {
  const row = (
    await db.query<{ client_id: string; client_secret_encrypted: string }>(
      `SELECT client_id, client_secret_encrypted FROM oauth_apps WHERE provider = $1`,
      [provider],
    )
  ).rows[0];
  if (!row) throw new ConnectorAuthError(`application ${OAUTH_PROVIDERS[provider].label} absente : ${PROVIDER_RULES[provider].settings}`);
  return { clientId: row.client_id, clientSecret: decryptField(keyring, row.client_secret_encrypted, secretContext(provider)) };
}

// ── Autorisation d'un compte ────────────────────────────────────────────

export const pendingAccountSchema = z.object({
  label: z.string().trim().min(1).max(80),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullable(),
  /** Connecteur à reconnecter (jetons expirés) plutôt qu'à créer. */
  connectorId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
  /** Ce que l'autorisation branche (lot 20) ; une demande d'avant le lot 20 est une boîte mail. */
  purpose: z.enum(OAUTH_PURPOSES).default("mail"),
});
export type PendingAccount = z.infer<typeof pendingAccountSchema>;

function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** Prépare l'aller chez le fournisseur : retourne l'adresse où envoyer le navigateur. */
export async function startAuthorization(
  db: Queryable,
  keyring: Keyring,
  input: {
    provider: OAuthProvider;
    account: z.input<typeof pendingAccountSchema>;
    redirectUri: string;
    endpoints?: OAuthEndpoints;
    now?: Date;
    /** Portées propres à l'usage (agenda, contacts) ; par défaut, celles du fournisseur. */
    scopes?: readonly string[];
  },
): Promise<{ authorizeUrl: string }> {
  const app = await readOAuthApp(db, keyring, input.provider).catch((error: unknown) => {
    throw new AppError("CONFLICT", error instanceof Error ? error.message : "application OAuth absente");
  });
  const now = input.now ?? new Date();
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  await db.query(`DELETE FROM oauth_states WHERE expires_at < $1`, [now]);
  await db.query(
    `INSERT INTO oauth_states (state_hash, provider, code_verifier_encrypted, account, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      sha256(state),
      input.provider,
      encryptField(keyring, verifier, `oauth:state:${sha256(state)}`),
      JSON.stringify(pendingAccountSchema.parse(input.account)),
      now,
      new Date(now.getTime() + STATE_TTL_MS),
    ],
  );
  const endpoints = input.endpoints ?? defaultEndpoints(input.provider);
  const url = new URL(endpoints.authorizeUrl);
  const rules = PROVIDER_RULES[input.provider];
  url.search = new URLSearchParams({
    client_id: app.clientId,
    response_type: "code",
    redirect_uri: input.redirectUri,
    scope: (input.scopes ?? OAUTH_PROVIDERS[input.provider].scopes).join(rules.scopeSeparator),
    state,
    ...(rules.pkce ? { code_challenge: pkceChallenge(verifier), code_challenge_method: "S256" } : {}),
    ...OAUTH_PROVIDERS[input.provider].extra,
    // Un agenda ou des contacts ne reçoivent que leurs portées : sans cela, Google
    // ajouterait au jeton celles déjà accordées (Gmail) au même compte.
    ...(input.scopes ? { include_granted_scopes: "false" } : {}),
  }).toString();
  return { authorizeUrl: url.toString() };
}

export type PendingAuthorization = { provider: OAuthProvider; account: PendingAccount; codeVerifier: string };

/** Retrouve et CONSOMME une demande (usage unique) ; erreur si inconnue ou expirée. */
export async function consumeAuthorization(
  db: Queryable,
  keyring: Keyring,
  state: string,
  now = new Date(),
): Promise<PendingAuthorization> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(state)) throw new AppError("INVALID_INPUT", "retour d'autorisation invalide");
  const row = (
    await db.query<{ provider: OAuthProvider; code_verifier_encrypted: string; account: unknown; expires_at: Date }>(
      `DELETE FROM oauth_states WHERE state_hash = $1 RETURNING provider, code_verifier_encrypted, account, expires_at`,
      [sha256(state)],
    )
  ).rows[0];
  if (!row || row.expires_at < now) throw new AppError("INVALID_INPUT", "demande d'autorisation inconnue ou expirée : recommence");
  return {
    provider: row.provider,
    account: pendingAccountSchema.parse(row.account),
    codeVerifier: decryptField(keyring, row.code_verifier_encrypted, `oauth:state:${sha256(state)}`),
  };
}

/**
 * À quoi sert une demande encore en cours, SANS la consommer : quand le retour
 * est refusé avant même de lire la demande (connexion de plus de 30 minutes),
 * Alex doit revenir sur la page d'où il est parti (Agenda ou Mails), et la
 * demande reste utilisable jusqu'à son expiration.
 */
export async function pendingPurpose(db: Queryable, state: string | null): Promise<OAuthPurpose | null> {
  if (!state || !/^[A-Za-z0-9_-]{20,100}$/.test(state)) return null;
  const row = (await db.query<{ account: unknown }>(`SELECT account FROM oauth_states WHERE state_hash = $1`, [sha256(state)])).rows[0];
  const parsed = pendingAccountSchema.safeParse(row?.account);
  return parsed.success ? parsed.data.purpose : null;
}

// ── Jetons ──────────────────────────────────────────────────────────────

export const oauthSecretsSchema = z.object({
  refreshToken: z.string().min(10),
  accessToken: z.string().min(10).nullish(),
  /** Fin de validité du jeton d'accès (ISO 8601). */
  accessTokenExpiresAt: z.iso.datetime().nullish(),
  /** Portées accordées par le fournisseur (notées depuis le lot 9). */
  grantedScope: z.string().max(2000).nullish(),
});
export type OAuthSecrets = z.infer<typeof oauthSecretsSchema>;

const tokenResponseSchema = z.object({
  access_token: z.string().min(10),
  expires_in: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400 * 30),
  refresh_token: z.string().min(10).optional(),
  scope: z.string().optional(),
});

/** Code d'erreur d'une réponse de jeton : `error` (OAuth), ou `errors[0]` (Strava : {resource, field, code}). */
function tokenErrorCode(data: { error?: unknown; errors?: unknown }): string | null {
  if (typeof data.error === "string") return data.error;
  const first = Array.isArray(data.errors) ? (data.errors[0] as { field?: unknown; code?: unknown } | undefined) : undefined;
  if (first && typeof first.code === "string") {
    // Strava : jeton de rafraîchissement, code ou application refusés = l'équivalent d'invalid_grant.
    return first.code === "invalid" && ["refresh_token", "code", "client_id", "client_secret"].includes(String(first.field))
      ? "invalid_grant"
      : first.code;
  }
  return null;
}

async function tokenRequest(
  provider: OAuthProvider,
  endpoints: OAuthEndpoints,
  body: Record<string, string>,
  doFetch: typeof fetch,
  signal?: AbortSignal,
): Promise<z.infer<typeof tokenResponseSchema>> {
  let response: Response;
  try {
    response = await doFetch(endpoints.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(body).toString(),
      signal,
    });
  } catch {
    throw new Error("fournisseur OAuth injoignable (erreur réseau)");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: unknown; errors?: unknown };
  if (!response.ok) {
    const code = tokenErrorCode(data) ?? `HTTP ${response.status}`;
    // invalid_grant : accès révoqué, mot de passe changé, ou jeton expiré (application Google « en test »).
    if (code === "invalid_grant" || code === "invalid_client" || code === "unauthorized_client" || response.status === 401) {
      throw new ConnectorAuthError(
        `accès refusé par le fournisseur (${code}) : reconnecte le compte dans ${PROVIDER_RULES[provider].settings}`,
      );
    }
    throw new Error(`échange de jeton refusé (${code})`);
  }
  return tokenResponseSchema.parse(data);
}

/** Échange le code reçu au retour contre les jetons (une seule fois). */
export async function exchangeCode(input: {
  provider: OAuthProvider;
  app: OAuthApp;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
  now?: Date;
}): Promise<OAuthSecrets> {
  const now = input.now ?? new Date();
  const tokens = await tokenRequest(
    input.provider,
    input.endpoints ?? defaultEndpoints(input.provider),
    {
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.app.clientId,
      client_secret: input.app.clientSecret,
      ...(PROVIDER_RULES[input.provider].pkce ? { code_verifier: input.codeVerifier } : {}),
    },
    input.fetch ?? fetch,
  );
  if (!tokens.refresh_token) {
    throw new AppError(
      "INVALID_INPUT",
      "le fournisseur n'a pas donné d'accès durable : retire l'accès de SYLAS dans ton compte puis recommence",
    );
  }
  return {
    refreshToken: tokens.refresh_token,
    accessToken: tokens.access_token,
    accessTokenExpiresAt: new Date(now.getTime() + tokens.expires_in * 1000).toISOString(),
    grantedScope: tokens.scope?.slice(0, 2000) ?? null,
  };
}

/**
 * Jeton d'accès valide pour au moins une minute : celui en mémoire, sinon un
 * nouveau obtenu avec le jeton de rafraîchissement (Microsoft en donne un
 * nouveau à chaque fois : il est enregistré aussitôt).
 */
export async function ensureAccessToken(input: {
  provider: OAuthProvider;
  app: OAuthApp;
  secrets: OAuthSecrets;
  saveSecrets: (secrets: OAuthSecrets) => Promise<void>;
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
  now?: Date;
  signal?: AbortSignal;
  /** Forcer le renouvellement (jeton refusé par l'API alors qu'il semblait valide). */
  force?: boolean;
}): Promise<{ accessToken: string; secrets: OAuthSecrets }> {
  const now = input.now ?? new Date();
  const expiresAt = input.secrets.accessTokenExpiresAt ? new Date(input.secrets.accessTokenExpiresAt) : null;
  if (!input.force && input.secrets.accessToken && expiresAt && expiresAt.getTime() - now.getTime() > 60_000) {
    return { accessToken: input.secrets.accessToken, secrets: input.secrets };
  }
  const tokens = await tokenRequest(
    input.provider,
    input.endpoints ?? defaultEndpoints(input.provider),
    {
      grant_type: "refresh_token",
      refresh_token: input.secrets.refreshToken,
      client_id: input.app.clientId,
      client_secret: input.app.clientSecret,
      ...(input.provider === "microsoft" ? { scope: microsoftRefreshScope(input.secrets.grantedScope) } : {}),
    },
    input.fetch ?? fetch,
    input.signal,
  );
  const secrets: OAuthSecrets = {
    refreshToken: tokens.refresh_token ?? input.secrets.refreshToken,
    accessToken: tokens.access_token,
    accessTokenExpiresAt: new Date(now.getTime() + tokens.expires_in * 1000).toISOString(),
    grantedScope: tokens.scope?.slice(0, 2000) ?? input.secrets.grantedScope ?? null,
  };
  await input.saveSecrets(secrets);
  return { accessToken: secrets.accessToken!, secrets };
}
