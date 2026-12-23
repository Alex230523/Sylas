import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST { giftId, id?, name, amountEur, … } — noter ou corriger une contribution (`crm.gift.contribution.save`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.gift.contribution.save"));
  } catch (error) {
    return failure(error);
  }
}
