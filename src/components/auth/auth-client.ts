"use client";

import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";

/**
 * Client Better Auth du navigateur : connexion par passkey, par mot de passe
 * + TOTP, gestion des passkeys et du second facteur. Il parle à
 * /api/auth/* sur la même origine (cookies httpOnly, jamais lisibles en JS).
 */
export const authClient = createAuthClient({
  plugins: [twoFactorClient(), passkeyClient()],
});

/** Traduit les erreurs fréquentes de Better Auth en messages clairs. */
export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  if (!error) return "";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Email ou mot de passe incorrect.";
    case "INVALID_TWO_FACTOR_CODE":
    case "INVALID_CODE":
      return "Code incorrect. Vérifie l'heure de ton téléphone et réessaie.";
    case "SESSION_NOT_FRESH":
      return "Pour cette action, reconfirme ton identité (connexion de moins de 10 minutes).";
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
    case "TOO_MANY_REQUESTS":
      return "Trop de tentatives. Patiente une minute.";
    default:
      break;
  }
  if (error.status === 429) return "Trop de tentatives. Patiente une minute.";
  return error.message || "L'opération a échoué.";
}
