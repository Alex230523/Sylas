import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST { personId, id?, title, … } — noter ou corriger un cadeau (`crm.gift.save`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.gift.save"));
  } catch (error) {
    return failure(error);
  }
}
