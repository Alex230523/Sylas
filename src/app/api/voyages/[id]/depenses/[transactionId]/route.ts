import { unlinkTripTransaction } from "@/domains/travel/trips";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/voyages/:id/depenses/:transactionId — délie une dépense du voyage (la transaction reste dans les Finances). */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; transactionId: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, transactionId } = await params;
    await unlinkTripTransaction(getPool(), id, transactionId, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
