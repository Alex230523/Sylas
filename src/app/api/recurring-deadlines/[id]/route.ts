import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT    /api/recurring-deadlines/:id — remplace l'échéance — `tasks.deadline.update`
 * DELETE /api/recurring-deadlines/:id — la supprime (les tâches déjà créées restent) — `tasks.deadline.delete`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ deadline: await ownerAction(request, "tasks.deadline.update", (deadline) => ({ id, deadline })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "tasks.deadline.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
