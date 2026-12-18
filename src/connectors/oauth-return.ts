import { AppError } from "../lib/errors";
import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { completeGoogleCalendarConnection, type GoogleConnectDeps } from "./google-accounts";
import { completeMailConnection, type MailConnectDeps } from "./mail-accounts";
import { consumeAuthorization, type OAuthPurpose } from "./oauth";

/**
 * Retour commun de Google et Microsoft (GET /api/mail/oauth/retour).
 *
 * Une seule adresse de retour est déclarée dans Google Cloud : celle des mails.
 * Le lot 20 y fait aussi revenir l'agenda (et plus tard les contacts) plutôt
 * que d'en demander une seconde à Alex. La demande (état à usage unique) est
 * consommée ICI, une fois, et dit à quoi sert l'autorisation ; la suite est
 * celle de son module. `purpose` est rendu même en cas d'erreur, pour que la
 * route ramène Alex sur la bonne page de réglages.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

export type OAuthReturnResult = { purpose: OAuthPurpose; connectorId: string };

export class OAuthReturnError extends Error {
  constructor(
    readonly purpose: OAuthPurpose,
    override readonly cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : "branchement en échec");
    this.name = "OAuthReturnError";
  }
}

export async function finishOAuthReturn(
  pool: Pool,
  keyring: Keyring,
  input: { state: string | null; code: string | null; error: string | null },
  options: { redirectUri: string; actor: Actor; meta?: Meta; deps?: MailConnectDeps & GoogleConnectDeps },
): Promise<OAuthReturnResult> {
  const now = options.deps?.now ?? new Date();
  let purpose: OAuthPurpose = "mail";
  try {
    if (!input.state) throw new AppError("INVALID_INPUT", "retour d'autorisation invalide");
    const pending = await consumeAuthorization(pool, keyring, input.state, now);
    purpose = pending.account.purpose;
    switch (purpose) {
      case "calendar":
        return { purpose, connectorId: (await completeGoogleCalendarConnection(pool, keyring, pending, input, options)).connectorId };
      case "mail":
        return { purpose, connectorId: (await completeMailConnection(pool, keyring, pending, input, options)).connectorId };
      default:
        throw new AppError("INVALID_INPUT", "ce branchement n'est pas encore possible : recommence depuis les réglages");
    }
  } catch (error) {
    throw new OAuthReturnError(purpose, error);
  }
}

/**
 * Ce qu'un retour refusé dit à Alex (plan unique, étape 06) : toujours une
 * phrase qui dit quoi faire, jamais un code (« RECENT_AUTH_REQUIRED »). Les
 * protections ne changent pas ; seule leur explication arrive enfin à l'écran.
 * `reconfirm` : la page propose le bouton qui renouvelle la connexion.
 */
export function returnFailure(error: unknown): { message: string; reconfirm: boolean; expected: boolean } {
  if (!(error instanceof AppError)) return { message: "le branchement a échoué : rebranche", reconfirm: false, expected: false };
  switch (error.code) {
    case "RECENT_AUTH_REQUIRED":
      return {
        message: "ta connexion à SYLAS a plus de 30 minutes : reconfirme ton identité ci-dessous, puis rebranche",
        reconfirm: true,
        expected: true,
      };
    case "UNAUTHENTICATED":
      return { message: "ta session SYLAS a expiré : reconnecte-toi, puis rebranche", reconfirm: false, expected: true };
    case "SECURITY_SETUP_REQUIRED":
      return { message: "termine d'abord la sécurité (passkey et code TOTP), puis rebranche", reconfirm: false, expected: true };
    default:
      // Un message écrit par le cœur dit déjà quoi faire ; un code nu ne dit rien.
      return {
        message: error.message && error.message !== error.code ? error.message : "le branchement a échoué : rebranche",
        reconfirm: false,
        expected: true,
      };
  }
}
