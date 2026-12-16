import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/business/payouts { contextId, kind, paidOn, grossEur, withholdingRate, note? } — note un versement reçu. Action `business.payout.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const id = await ownerAction(request, "business.payout.create");
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
