import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { isRecentAuth, ownerSecurity, type OwnerSecurity } from "@/lib/auth/owner";
import { getAuth, getPool } from "./runtime";

/**
 * Vérification de la session, à appeler en tête de CHAQUE page et de CHAQUE
 * route API privée (défense en profondeur : on ne compte ni sur la mise en
 * page parente ni sur src/proxy.ts pour protéger une donnée).
 */
export type OwnerSession = {
  userId: string;
  name: string;
  email: string;
  sessionId: string;
  sessionCreatedAt: Date;
  sessionExpiresAt: Date;
  security: OwnerSecurity;
};

async function loadSession(requestHeaders: Headers): Promise<OwnerSession | null> {
  const data = await getAuth().api.getSession({ headers: requestHeaders });
  if (!data) return null;
  return {
    userId: data.user.id,
    name: data.user.name,
    email: data.user.email,
    sessionId: data.session.id,
    sessionCreatedAt: new Date(data.session.createdAt),
    sessionExpiresAt: new Date(data.session.expiresAt),
    security: await ownerSecurity(getPool(), data.user.id),
  };
}

/** Session de la requête en cours (pages et mises en page), mise en cache le temps du rendu. */
export const getOwnerSession = cache(async (): Promise<OwnerSession | null> => loadSession(await headers()));

/**
 * Pour une page privée : renvoie vers /connexion sans session, et vers les
 * réglages de sécurité tant que passkey et TOTP ne sont pas configurés.
 */
export async function requireOwnerPage(options: { allowIncompleteSecurity?: boolean } = {}): Promise<OwnerSession> {
  const session = await getOwnerSession();
  if (!session) redirect("/connexion");
  if (!session.security.complete && !options.allowIncompleteSecurity) redirect("/reglages/securite?premiere-connexion=1");
  return session;
}

/** Pour une route API privée : lève une AppError (401/403) au lieu de rediriger. */
export async function requireOwnerApi(
  request: Request,
  options: { allowIncompleteSecurity?: boolean; recentAuth?: boolean } = {},
): Promise<OwnerSession> {
  const session = await loadSession(request.headers);
  if (!session) throw new AppError("UNAUTHENTICATED");
  if (!session.security.complete && !options.allowIncompleteSecurity) throw new AppError("SECURITY_SETUP_REQUIRED");
  if (options.recentAuth && !isRecentAuth(session.sessionCreatedAt)) throw new AppError("RECENT_AUTH_REQUIRED");
  return session;
}
