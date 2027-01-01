import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/calendar/events/:id/tache — l'événement devient une tâche : il reste en place (même créneau,
 * mêmes liens, même entrée dans Apple Calendar) et devient le créneau d'une tâche neuve.
 * Action `calendar.event.to_task`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const { task, event } = await ownerAction(request, "calendar.event.to_task", () => ({ id }));
    return json({ taskId: task.id, eventId: event.id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
