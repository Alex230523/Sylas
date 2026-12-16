import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/homestead/elements/:id (`homestead.element.update`) ; DELETE — retire l'élément (`homestead.element.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.element.update", (patch) => ({ id, patch }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.element.remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
