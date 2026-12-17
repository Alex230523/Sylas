import { handleMcpMessage } from "@/actions/mcp";
import { publicUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { requireAgent } from "@/server/agents";
import { failure, json, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * POST /api/agents/v1/mcp — le protocole MCP de SYLAS (lot 17, partie 2),
 * transport « HTTP en flux » réduit à des réponses JSON : un message
 * JSON-RPC par requête, une réponse par requête, rien pour une notification
 * (202). Claude Code s'y branche directement ; Claude Desktop par
 * l'extension-pont (`mcp/`).
 *
 *   Authorization: Bearer sylas_agt_…   (Réglages › Agents)
 *
 * Une requête qui annonce une autre origine que SYLAS est refusée (une page
 * web ne doit pas parler au serveur MCP à travers le navigateur d'Alex).
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 64 * 1024;

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== publicUrl().origin) throw new AppError("INVALID_ORIGIN");
    const agent = await requireAgent(request);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) throw new AppError("TOO_LARGE");
    const body = await request.text();
    if (body.length > MAX_BYTES) throw new AppError("TOO_LARGE");
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON illisible" } }, { status: 400 });
    }
    const response = await handleMcpMessage(
      { pool: getPool(), agent, meta: requestMeta(request), services: { keyring: getKeyring }, deps: { keyring: getKeyring() } },
      message,
    );
    return response ? json(response) : new Response(null, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}

/** Pas de flux d'événements ni de session à fermer : SYLAS ne parle que quand on lui demande. */
function notAllowed() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
export const GET = notAllowed;
export const DELETE = notAllowed;
