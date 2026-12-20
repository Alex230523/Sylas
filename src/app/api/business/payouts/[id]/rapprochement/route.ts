import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/business/payouts/:id/rapprochement { transactionItemId } — rapproche le versement d'une rentrée du compte
 * personnel. Action `business.payout.receipt.link`.
 * DELETE /api/business/payouts/:id/rapprochement — défait ce rapprochement. Action `business.payout.receipt.unlink`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const payoutId = uuidParam((await params).id);
    await ownerAction(request, "business.payout.receipt.link", (body) => ({ ...(body as object), payoutId }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const payoutId = uuidParam((await params).id);
    await ownerAction(request, "business.payout.receipt.unlink", () => ({ payoutId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
