import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks/:id/plan { date, time, durationMinutes?, calendarId? } —
 * place la tâche dans un créneau : événement dans Apple Calendar + lien + jour prévu.
 * Action `tasks.plan`.
 *
 * DELETE /api/tasks/:id/plan — la remet au carnet : sans jour, hors de sa
 * période de flow, ses créneaux à venir retirés. Action `tasks.unplan`.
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

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const { task, slotsRemoved } = await ownerAction(request, "tasks.unplan", () => ({ id }));
    return json({ task, slotsRemoved });
  } catch (error) {
    return failure(error);
  }
}
