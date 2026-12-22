import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/envois/verifier — cherche un envoi incertain dans l'historique (`messages.send.verify`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.send.verify"));
  } catch (error) {
    return failure(error);
  }
}
