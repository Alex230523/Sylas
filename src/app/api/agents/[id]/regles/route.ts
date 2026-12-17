import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * PUT /api/agents/:id/regles { action, policy } — la règle d'une action pour
 * cet agent (`autonomous`, `validation`, `forbidden`, ou `null` pour revenir
 * à la matrice). Action `agents.policy.set`.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "agents.policy.set", (body) => ({ ...(body as object), agentId: id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
