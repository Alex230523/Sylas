import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/mentions { mentionId, personId } — rattacher une mention à une fiche (action `crm.mention.attach`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.mention.attach"));
  } catch (error) {
    return failure(error);
  }
}
