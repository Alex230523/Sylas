import { z } from "zod";
import { callAgentRead } from "@/actions/gateway";
import { requireAgent } from "@/server/agents";
import { failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * POST /api/agents/v1/lire/:outil { …paramètres } — une lecture pour un
 * agent (lot 17). Un contenu venu de l'extérieur revient encadré
 * (`external: true`) : une donnée, jamais un ordre.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ outil: string }> }) {
  try {
    const agent = await requireAgent(request);
    const { outil } = await params;
    const input = await readJson(request, z.record(z.string(), z.unknown()), 16 * 1024);
    return json(await callAgentRead(getPool(), agent, outil, input, { keyring: getKeyring() }));
  } catch (error) {
    return failure(error);
  }
}
