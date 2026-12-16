import { hashPassword } from "better-auth/crypto";
import { AppError } from "../errors";
import { withTransaction, type Queryable } from "../db";
import { audit } from "../audit/audit";
import { notify } from "../notifications/notifications";

/**
 * ACCÈS D'URGENCE (docs/runbooks/acces-d-urgence.md).
 *
 * Quand plus aucune méthode de connexion ne marche (passkeys perdues ET plus
 * de code TOTP ni de code de récupération), Alex remet la sécurité à zéro
 * DEPUIS LA CONSOLE DU NAS (scripts/owner-recovery.ts). L'accès physique au
 * NAS et à son compte administrateur est la preuve d'identité ultime : ce
 * chemin n'existe pas dans l'interface web.
 *
 * Effets, dans une seule transaction :
 * - toutes les passkeys et le second facteur TOTP sont supprimés ;
 * - toutes les sessions sont fermées ;
 * - le mot de passe est remplacé si un nouveau est fourni ;
 * - `auth.recovery_used` est écrit dans le journal d'audit et une alerte
 *   critique part sur les appareils abonnés.
 * À la connexion suivante (email + mot de passe), SYLAS exige de reconfigurer
 * passkey et TOTP avant d'ouvrir le cockpit (src/server/session.ts).
 */
export type RecoveryResult = {
  email: string;
  passkeysRemoved: number;
  sessionsClosed: number;
  passwordChanged: boolean;
};

export async function resetOwnerSecurity(db: Queryable, options: { newPassword?: string } = {}): Promise<RecoveryResult> {
  if (options.newPassword !== undefined && (options.newPassword.length < 12 || options.newPassword.length > 256)) {
    throw new AppError("INVALID_INPUT", "le mot de passe doit contenir entre 12 et 256 caractères");
  }
  const passwordHash = options.newPassword === undefined ? undefined : await hashPassword(options.newPassword);
  return withTransaction(db, async (client) => {
    const owner = (await client.query<{ id: string; email: string }>(`SELECT id, email FROM "user" WHERE role = 'owner' FOR UPDATE`))
      .rows[0];
    if (!owner) throw new AppError("NOT_FOUND", "aucun compte : utiliser l'écran d'installation");
    const passkeys = await client.query(`DELETE FROM passkey WHERE "userId" = $1`, [owner.id]);
    await client.query(`DELETE FROM "twoFactor" WHERE "userId" = $1`, [owner.id]);
    await client.query(`UPDATE "user" SET "twoFactorEnabled" = false, "updatedAt" = now() WHERE id = $1`, [owner.id]);
    const sessions = await client.query(`DELETE FROM session WHERE "userId" = $1`, [owner.id]);
    let passwordChanged = false;
    if (passwordHash) {
      const updated = await client.query(
        `UPDATE account SET password = $2, "updatedAt" = now() WHERE "userId" = $1 AND "providerId" = 'credential'`,
        [owner.id, passwordHash],
      );
      if (!updated.rowCount) throw new AppError("NOT_FOUND", "compte sans mot de passe enregistré");
      passwordChanged = true;
    }
    const result: RecoveryResult = {
      email: owner.email,
      passkeysRemoved: passkeys.rowCount ?? 0,
      sessionsClosed: sessions.rowCount ?? 0,
      passwordChanged,
    };
    await audit(client, {
      actor: "system",
      action: "auth.recovery_used",
      target: owner.id,
      details: { passkeysRemoved: result.passkeysRemoved, sessionsClosed: result.sessionsClosed, passwordChanged },
    });
    await notify(client, {
      level: "critical",
      title: "Accès d'urgence utilisé : sécurité remise à zéro",
      body: "Passkeys et second facteur supprimés depuis la console du NAS. Si ce n'est pas toi, coupe SYLAS et change les mots de passe.",
      href: "/reglages/securite",
      source: "system",
    });
    return result;
  });
}
