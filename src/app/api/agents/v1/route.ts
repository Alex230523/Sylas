import { agentCatalog } from "@/actions/gateway";
import { requireAgent } from "@/server/agents";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";

/**
 * GET /api/agents/v1 — ce que l'agent peut faire (lot 17, ADR 0047) : ses
 * outils de lecture et ses actions, avec leur politique et le schéma JSON de
 * leur entrée. Rien de ce qui lui est interdit n'y figure.
 *
 *   Authorization: Bearer sylas_agt_…   (Réglages › Agents)
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const agent = await requireAgent(request);
    return json(await agentCatalog(getPool(), agent));
  } catch (error) {
    return failure(error);
  }
}
