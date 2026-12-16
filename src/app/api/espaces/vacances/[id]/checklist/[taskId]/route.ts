import { memberAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * PATCH /api/espaces/vacances/:id/checklist/:taskId { done } — un proche coche
 * ou décoche une ligne de la checklist d'un voyage partagé
 * (`travel.shared_checklist.toggle`). Espace « Vacances » en écriture (lot 16).
 */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; taskId: string }> }) {
  try {
    const { id, taskId } = await params;
    const tripId = uuidParam(id);
    const task = uuidParam(taskId);
    await memberAction(request, "travel.shared_checklist.toggle", (body) => ({
      tripId,
      taskId: task,
      done: (body as { done?: unknown } | null)?.done,
    }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
