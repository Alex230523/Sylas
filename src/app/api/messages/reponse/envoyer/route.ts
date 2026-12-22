import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/envoyer — met la réponse dans la file d'envoi, une seule fois par jeton (`messages.send`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.send"));
  } catch (error) {
    return failure(error);
  }
}
