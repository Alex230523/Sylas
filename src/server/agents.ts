import "server-only";
import { authenticateAgent, type Agent } from "@/domains/agents/agents";
import { AppError } from "@/lib/errors";
import { requestMeta } from "./http";
import { allowRequest } from "./rate-limit";
import { getPool } from "./runtime";

/**
 * La porte des agents (lot 17, ADR 0047) : un jeton `sylas_agt_…` dans
 * l'en-tête Authorization, jamais un cookie (un navigateur ne l'envoie pas
 * de lui-même : pas de risque de requête forgée). SYLAS reste joignable par
 * Tailscale seulement. Les jetons faux sont freinés par adresse.
 */
export async function requireAgent(request: Request): Promise<Agent> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const agent = token ? await authenticateAgent(getPool(), token) : null;
  if (!agent) {
    const ip = requestMeta(request).ipAddress ?? "inconnue";
    if (!allowRequest(`agent-refus:${ip}`, 20, 60_000)) throw new AppError("RATE_LIMITED", "trop d'essais de jeton");
    throw new AppError("UNAUTHENTICATED", "jeton d'agent absent, révoqué, expiré ou inconnu");
  }
  return agent;
}
