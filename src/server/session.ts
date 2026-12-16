import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { isRecentAuth, ownerSecurity, type OwnerSecurity } from "@/lib/auth/owner";
import { allowsSpace, loadSpaceGrants, type SharedSpace, type SpaceGrant, type SpaceLevel } from "@/lib/spaces";
import { getAuth, getPool } from "./runtime";

/**
 * Vérification de la session, à appeler en tête de CHAQUE page et de CHAQUE
 * route API privée (défense en profondeur : on ne compte ni sur la mise en
 * page parente ni sur src/proxy.ts pour protéger une donnée).
 */
export type OwnerSession = {
  userId: string;
  /** « owner » : Alex ; « member » : un proche (lot 16), qui n'entre jamais dans les pages d'Alex. */
  role: "owner" | "member";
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
    // Tout ce qui n'est pas explicitement le propriétaire est traité comme un proche.
    role: (data.user as { role?: unknown }).role === "owner" ? "owner" : "member",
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
  // Un proche n'entre jamais dans les pages d'Alex, même sa page de sécurité.
  if (session.role !== "owner") redirect("/proches");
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
  // Vérifié avant tout le reste : un proche n'apprend rien d'une route d'Alex, pas même l'état de sa propre sécurité.
  if (session.role !== "owner") throw new AppError("FORBIDDEN", "réservé au propriétaire");
  if (!session.security.complete && !options.allowIncompleteSecurity) throw new AppError("SECURITY_SETUP_REQUIRED");
  if (options.recentAuth && !isRecentAuth(session.sessionCreatedAt)) throw new AppError("RECENT_AUTH_REQUIRED");
  return session;
}

/**
 * Pour une page de l'espace des proches (/proches) : renvoie Alex vers son
 * cockpit, et un proche vers sa page de sécurité tant que passkey et second
 * facteur manquent (même exigence que pour Alex, ADR 0046).
 */
export async function requireMemberPage(options: { allowIncompleteSecurity?: boolean } = {}): Promise<OwnerSession> {
  const session = await getOwnerSession();
  if (!session) redirect("/connexion");
  if (session.role !== "member") redirect("/");
  if (!session.security.complete && !options.allowIncompleteSecurity) redirect("/proches/securite");
  return session;
}

/**
 * Pour une page d'un espace partagé (lot 16) : un proche dont la sécurité est
 * complète ET à qui Alex a ouvert cet espace. Sinon, retour à ses espaces.
 * Les espaces sont relus en base : un accès retiré vaut tout de suite.
 */
export async function requireMemberSpace(space: SharedSpace): Promise<{ session: OwnerSession; grants: SpaceGrant[] }> {
  const session = await requireMemberPage();
  const grants = await loadSpaceGrants(getPool(), session.userId);
  if (!allowsSpace(grants, space, "read")) redirect("/proches");
  return { session, grants };
}

/**
 * Pour une route d'un espace partagé : un proche (jamais Alex, qui a ses
 * propres routes), sécurité complète, espace ouvert au niveau demandé.
 */
export async function requireMemberApi(request: Request, space: SharedSpace, level: SpaceLevel = "read"): Promise<OwnerSession> {
  const session = await loadSession(request.headers);
  if (!session) throw new AppError("UNAUTHENTICATED");
  if (session.role !== "member") throw new AppError("FORBIDDEN", "réservé aux proches");
  if (!session.security.complete) throw new AppError("SECURITY_SETUP_REQUIRED");
  if (!allowsSpace(await loadSpaceGrants(getPool(), session.userId), space, level)) throw new AppError("FORBIDDEN", "espace fermé");
  return session;
}
