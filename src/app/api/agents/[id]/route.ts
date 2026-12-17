import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * PATCH /api/agents/:id { name?, modules?, perMinute?, perDay?, validDays? } — action `agents.update`.
 * DELETE /api/agents/:id — révoque l'agent (action `agents.revoke`).
 */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return json({ agent: await ownerAction(request, "agents.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "agents.revoke", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
