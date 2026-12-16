import { z } from "zod";
import { AppError } from "../errors";
import type { Queryable } from "../db";
import { safeEqual } from "../crypto/field-encryption";
import { RECENT_AUTH_SECONDS } from "./config";

/**
 * Le propriétaire de SYLAS : création unique, état de sa sécurité, fraîcheur
 * de sa connexion. Les proches (lot 16) ont leur propre domaine
 * (src/domains/members).
 */
export async function ownerExists(db: Queryable): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(`SELECT EXISTS (SELECT 1 FROM "user" WHERE role = 'owner') AS exists`);
  return result.rows[0]!.exists;
}

export const ownerSetupSchema = z.object({
  token: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(12, "12 caractères minimum").max(256),
});

export type OwnerSetup = z.infer<typeof ownerSetupSchema>;

/**
 * Vérifie qu'une installation est autorisée : jeton présent dans la
 * configuration, jeton saisi identique (comparaison à temps constant), et
 * aucun compte existant. Lève une AppError sinon.
 */
export async function assertSetupAllowed(db: Queryable, submittedToken: string, expectedToken: string | undefined): Promise<void> {
  if (!expectedToken) throw new AppError("FORBIDDEN", "installation fermée : SYLAS_SETUP_TOKEN n'est pas configuré");
  if (!safeEqual(submittedToken, expectedToken)) throw new AppError("FORBIDDEN", "jeton d'installation incorrect");
  if (await ownerExists(db)) throw new AppError("CONFLICT", "le compte du propriétaire existe déjà");
}

export type OwnerSecurity = {
  twoFactorEnabled: boolean;
  passkeys: number;
  /** Accès complet seulement avec passkey ET TOTP de secours (ADR 0008). */
  complete: boolean;
};

export async function ownerSecurity(db: Queryable, userId: string): Promise<OwnerSecurity> {
  const result = await db.query<{ two_factor: boolean | null; passkeys: number }>(
    `SELECT u."twoFactorEnabled" AS two_factor,
            (SELECT count(*)::int FROM passkey p WHERE p."userId" = u.id) AS passkeys
       FROM "user" u WHERE u.id = $1`,
    [userId],
  );
  const row = result.rows[0];
  const twoFactorEnabled = row?.two_factor === true;
  const passkeys = row?.passkeys ?? 0;
  return { twoFactorEnabled, passkeys, complete: twoFactorEnabled && passkeys > 0 };
}

/**
 * Une connexion est « récente » si la session a été ouverte il y a moins de
 * 10 minutes. Les zones sensibles (sécurité, export, finances, santé, envoi de
 * mail) l'exigent : il faut se reconnecter (Face ID) pour y agir.
 */
export function isRecentAuth(sessionCreatedAt: Date, now = new Date(), maxAgeSeconds = RECENT_AUTH_SECONDS): boolean {
  return now.getTime() - sessionCreatedAt.getTime() < maxAgeSeconds * 1000;
}
