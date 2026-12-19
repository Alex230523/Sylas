import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/business/funding-receipts/:transactionItemId — défait un rapprochement (`business.funding.receipt.unlink`). */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const transactionItemId = uuidParam((await params).id);
    await ownerAction(request, "business.funding.receipt.unlink", () => ({ transactionItemId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
