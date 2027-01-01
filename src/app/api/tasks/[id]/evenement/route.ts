import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks/:id/evenement { slot?: { date, time, durationMinutes?, calendarId? } } — la tâche devient un
 * événement : son créneau redevient un événement ordinaire (sans créneau : `slot` est obligatoire) ; la tâche
 * est archivée, jamais supprimée, et l'événement garde un lien « Créé depuis » vers elle.
 * Action `tasks.to_event`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const { event, archivedTaskId } = await ownerAction(request, "tasks.to_event", (body) => ({
      id,
      slot: (body as { slot?: unknown } | null)?.slot ?? null,
    }));
    return json({ eventId: event.id, archivedTaskId }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
