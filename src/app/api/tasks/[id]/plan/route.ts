import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks/:id/plan { date, time, durationMinutes?, calendarId? } —
 * place la tâche dans un créneau : événement dans Apple Calendar + lien + jour prévu.
 * Action `tasks.plan`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const result = await ownerAction(request, "tasks.plan", (slot) => ({ id, slot }));
    return json({ task: result.task, event: result.event }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
