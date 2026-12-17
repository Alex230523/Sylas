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
