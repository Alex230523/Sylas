import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/finances/biens/:id — modifie la fiche (`finances.property.update`) ; DELETE — retire le bien (`finances.property.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "finances.property.update", (patch) => ({ id, patch }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "finances.property.remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
