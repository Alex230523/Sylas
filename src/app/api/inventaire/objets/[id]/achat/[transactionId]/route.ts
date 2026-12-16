import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/inventaire/objets/:id/achat/:transactionId — détache l'achat. Action `inventory.purchase.unlink`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; transactionId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const transactionId = uuidParam(p.transactionId);
    await ownerAction(request, "inventory.purchase.unlink", () => ({ objectId: id, transactionId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
