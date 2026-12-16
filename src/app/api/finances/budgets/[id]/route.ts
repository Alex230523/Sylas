import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/finances/budgets/:id { contextId } — change l'entité d'un budget suivi ; ses transactions suivent. Action `finances.budget.set_context`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "finances.budget.set_context", (body) => ({ ...(body as object), connectorId: id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
