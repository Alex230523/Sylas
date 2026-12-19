import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/business/funding/:id/tranches { dueOn, amountEur } — une tranche attendue (`business.funding.installment.add`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const fundingId = uuidParam((await params).id);
    // Le financement vient de l'adresse, jamais du corps.
    return json(await ownerAction(request, "business.funding.installment.add", (body) => ({ ...(body as object), fundingId })));
  } catch (error) {
    return failure(error);
  }
}
