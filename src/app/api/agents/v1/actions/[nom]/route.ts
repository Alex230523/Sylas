import { z } from "zod";
import { callAgentAction } from "@/actions/gateway";
import { requireAgent } from "@/server/agents";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * POST /api/agents/v1/actions/:nom { …entrée de l'action } — une action pour
 * un agent (lot 17, ADR 0050). « Seule » : exécutée (200, `done`). « Sur
 * validation » : proposée à Alex dans « À valider » (202, `proposed`).
 * Interdite ou module fermé : 403, inscrit à l'audit.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ nom: string }> }) {
  try {
    const agent = await requireAgent(request);
    const { nom } = await params;
    const input = await readJson(request, z.unknown(), 64 * 1024);
    const result = await callAgentAction(getPool(), agent, nom, input, requestMeta(request), { keyring: getKeyring });
    return json(result, { status: result.status === "proposed" ? 202 : 200 });
  } catch (error) {
    return failure(error);
  }
}
