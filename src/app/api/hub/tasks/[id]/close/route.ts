import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/hub/tasks/:id/close — ferme la tâche dans l'application d'où elle vient (par le worker). Action `hub.task.close`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "hub.task.close", () => ({ id }));
    return json({ ok: true }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
