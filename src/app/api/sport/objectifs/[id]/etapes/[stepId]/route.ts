import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/sport/objectifs/:id/etapes/:stepId { done } — coche ou décoche une étape (`sport.goal.step`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; stepId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id: rawId, stepId: rawStep } = await params;
    const id = uuidParam(rawId);
    const stepId = uuidParam(rawStep);
    await ownerAction(request, "sport.goal.step", (body) => ({ ...(body as object), id, stepId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
