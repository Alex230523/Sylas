import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/inventaire/etageres/:id — règle une étagère. Action `inventory.shelf.update`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "inventory.shelf.update", (patch) => ({ id, patch }), { maxBytes: 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
