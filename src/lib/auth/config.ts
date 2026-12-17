import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import type { Pool } from "../db";
import { audit, type Actor } from "../audit/audit";
import { alertOnNewSignInAddress, describeUserAgent } from "./sign-in-alerts";

/**
 * Authentification de SYLAS (ADR 0008), avec Better Auth.
 *
 * - Un seul propriétaire (Alex) et cinq proches au plus (lot 16). L'inscription
 *   publique est coupée (`/sign-up/email` répond 404) ; le propriétaire se crée
 *   une fois par l'écran d'installation protégé par SYLAS_SETUP_TOKEN
 *   (src/lib/auth/owner.ts), un proche seulement par une invitation d'Alex. La
 *   base fixe le rôle elle-même : le premier compte est le propriétaire, les
 *   suivants des proches (trigger user_role_guard, index user_single_owner).
 * - Connexion quotidienne par passkey (Face ID, Touch ID, clé de sécurité).
 * - Secours : email + mot de passe, TOUJOURS suivis du code TOTP (application
 *   d'authentification) ou d'un code de récupération.
 * - Sessions courtes (12 h sans activité par défaut) ; une session est
 *   « récente » pendant 30 minutes, durée exigée pour les zones sensibles.
 * - Limitation des tentatives stockée en base (résiste aux redémarrages).
 * - Connexion depuis une adresse jamais vue → alerte sur l'iPhone
 *   (src/lib/auth/sign-in-alerts.ts).
 *
 * Ce fichier ne dépend pas de Next.js : la route /api/auth/[...all] ne fait
 * que lui passer les requêtes (src/app/api/auth/[...all]/route.ts).
 */
export type AuthSettings = {
  pool: Pool;
  /** Adresse publique (SYLAS_URL) : origine des cookies et identifiant des passkeys. */
  baseUrl: URL;
  secret: string;
  sessionHours: number;
};

/** Durée pendant laquelle une connexion compte comme « récente » (zones sensibles). */
export const RECENT_AUTH_SECONDS = 30 * 60;

export function createAuth({ pool, baseUrl, secret, sessionHours }: AuthSettings) {
  return betterAuth({
    appName: "SYLAS",
    baseURL: baseUrl.origin,
    secret,
    database: pool,
    trustedOrigins: [baseUrl.origin],
    user: {
      additionalFields: {
        // Lot 16 : « owner » (Alex) ou « member » (un proche). Jamais lu dans une
        // demande (input: false) ; la base le fixe elle-même (trigger user_role_guard).
        role: { type: "string", required: false, input: false, defaultValue: "member" },
      },
    },
    // Pas d'inscription publique ni de réinitialisation par email (aucun envoi de mail au lot 0).
    disabledPaths: ["/sign-up/email", "/request-password-reset", "/reset-password", "/forget-password"],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 256,
      requireEmailVerification: false,
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      expiresIn: sessionHours * 60 * 60,
      // Prolonge la session au plus une fois par quart d'heure d'activité.
      updateAge: 15 * 60,
      freshAge: RECENT_AUTH_SECONDS,
      // Pas de cache de session dans le cookie : une session révoquée l'est immédiatement.
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "sylas",
      // Derrière Caddy, l'adresse du client arrive dans X-Forwarded-For.
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    plugins: [
      twoFactor({
        issuer: "SYLAS",
        backupCodeOptions: { amount: 10, length: 10 },
        accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
      }),
      passkey({
        rpID: baseUrl.hostname,
        rpName: "SYLAS",
        origin: baseUrl.origin,
        // Passkey « découvrable » (connexion sans saisir l'email) et biométrie exigée.
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      }),
    ],
    databaseHooks: {
      session: {
        create: {
          after: async (session, context) => {
            // Avec le TOTP activé, le mot de passe seul crée une session aussitôt
            // supprimée par le plugin twoFactor : on la note comme « mot de passe
            // vérifié », la vraie session arrive après le second facteur.
            const pending = context?.path === "/sign-in/email" && (await twoFactorEnabled(pool, session.userId));
            await audit(pool, {
              actor: await actorOfUser(pool, session.userId),
              action: pending ? "auth.password_verified" : "auth.session_created",
              target: pending ? null : session.id,
              details: { method: pending ? "mot de passe (second facteur demandé)" : signInMethod(context?.path) },
              ipAddress: session.ipAddress ?? null,
              userAgent: session.userAgent ?? null,
            });
            if (!pending) {
              // Une alerte qui échoue ne doit jamais empêcher la connexion (l'audit, lui, est écrit).
              await alertOnNewSignInAddress(pool, session.ipAddress ?? null, describeUserAgent(session.userAgent)).catch(() => false);
            }
          },
        },
      },
    },
  });
}

/** Alex s'inscrit « owner » dans l'audit ; un proche, « member:<son identifiant> » (lot 16). */
async function actorOfUser(pool: Pool, userId: string): Promise<Actor> {
  const result = await pool.query<{ role: string }>('SELECT role FROM "user" WHERE id = $1', [userId]);
  return result.rows[0]?.role === "owner" ? "owner" : `member:${userId}`;
}

async function twoFactorEnabled(pool: Pool, userId: string): Promise<boolean> {
  const result = await pool.query<{ enabled: boolean | null }>('SELECT "twoFactorEnabled" AS enabled FROM "user" WHERE id = $1', [userId]);
  return result.rows[0]?.enabled === true;
}

export type Auth = ReturnType<typeof createAuth>;

/** Méthode de connexion lisible dans le journal d'audit, d'après la route appelée. */
export function signInMethod(path: string | undefined): string {
  if (!path) return "inconnue";
  if (path.includes("passkey")) return "passkey";
  if (path.includes("two-factor")) return "mot de passe + second facteur";
  if (path.includes("sign-up")) return "installation";
  if (path.includes("sign-in/email")) return "mot de passe";
  return path;
}
