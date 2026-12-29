import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks/:id/jour { date } — change le jour prévu de la tâche (point de fin de journée) : hors de sa
 * période de flow, ses créneaux à venir retirés. Action `tasks.move_day`. À ne pas confondre avec
 * `/reporter` (plan unique 22), qui déplace l'échéance.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const { task, slotsRemoved } = await ownerAction(request, "tasks.move_day", (body) => ({ id, ...(body as { date: string }) }));
    return json({ task, slotsRemoved });
  } catch (error) {
    return failure(error);
  }
}
