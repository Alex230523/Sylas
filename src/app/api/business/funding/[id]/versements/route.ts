import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/business/funding/:id/versements { transactionItemId } — rapproche une rentrée du compte du club (`business.funding.receipt.link`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const fundingId = uuidParam((await params).id);
    return json(await ownerAction(request, "business.funding.receipt.link", (body) => ({ ...(body as object), fundingId })));
  } catch (error) {
    return failure(error);
  }
}
