import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/calendar/flow/taches/:taskId — sort la tâche de sa période (`calendar.flow.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ taskId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const taskId = uuidParam((await params).taskId);
    await ownerAction(request, "calendar.flow.remove", () => ({ taskId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
