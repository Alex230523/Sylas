import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/tasks/:id — modifie une tâche (champs, état : cocher = { status: "done" }) — action `tasks.update`
 * DELETE /api/tasks/:id — archive la tâche et ses sous-tâches — action `tasks.archive`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ task: await ownerAction(request, "tasks.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "tasks.archive", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
