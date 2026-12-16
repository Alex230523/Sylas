import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/voyages/:id/depenses/:transactionId — détache la dépense du voyage. Action `travel.expense.unlink`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; transactionId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const transactionId = uuidParam(p.transactionId);
    await ownerAction(request, "travel.expense.unlink", () => ({ tripId: id, transactionId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
