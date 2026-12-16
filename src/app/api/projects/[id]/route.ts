import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/projects/:id — modifie le projet (`tasks.project.update`) ; DELETE — l'archive (`tasks.project.archive`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ project: await ownerAction(request, "tasks.project.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "tasks.project.archive", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
