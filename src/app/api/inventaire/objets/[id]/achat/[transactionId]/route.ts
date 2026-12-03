import { unlinkPurchase } from "@/domains/inventory/objects";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/inventaire/objets/:id/achat/:transactionId — délie la transaction (rien n'est écrit dans Actual). */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; transactionId: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, transactionId } = await params;
    await unlinkPurchase(getPool(), id, transactionId, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
