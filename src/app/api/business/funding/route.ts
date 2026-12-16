import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/business/funding { contextId, kind, name, amountEur, … } — ajoute un sponsor ou un subside. Action `business.funding.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const id = await ownerAction(request, "business.funding.create");
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
