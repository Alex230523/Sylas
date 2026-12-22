import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/envois/reessayer — réessaie un envoi en échec (`messages.send.retry`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.send.retry"));
  } catch (error) {
    return failure(error);
  }
}
