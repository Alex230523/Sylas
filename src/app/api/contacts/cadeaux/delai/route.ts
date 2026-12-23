import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST { personId, days } — jours avant l'anniversaire pour préparer un cadeau (`crm.gift.lead`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.gift.lead"));
  } catch (error) {
    return failure(error);
  }
}
