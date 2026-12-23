import { z } from "zod";
import { prepareTransform } from "@/domains/transform/transform";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/transformer?source=mail|message&id=… — ce que « Transformer en… » préremplit, ce qui manque et ce qui
 * existe déjà (lecture seule). POST { source, values, another? } — crée l'élément confirmé (`communication.transform`).
 */
export const dynamic = "force-dynamic";

const query = z.object({ type: z.enum(["mail", "message"]), id: z.uuid() });

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    const source = query.parse({ type: params.get("source"), id: params.get("id") });
    const pool = getPool();
    const [proposal, contexts] = await Promise.all([prepareTransform(pool, getKeyring(), source), listContexts(pool)]);
    return json({
      proposal,
      contexts: contexts.map((c) => ({ id: c.id, label: c.label, project: isProjectContext(c) })),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const result = await ownerAction(request, "communication.transform");
    return json({ result }, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
