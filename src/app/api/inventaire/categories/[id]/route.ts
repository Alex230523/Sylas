import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/inventaire/categories/:id (`inventory.category.update`) ; DELETE — la retire, ses objets remontent (`inventory.category.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "inventory.category.update", (patch) => ({ id, patch }), { maxBytes: 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "inventory.category.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
