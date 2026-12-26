import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/envois/confirmer — Alex dit si un fichier à l'envoi incertain est parti (`messages.send.settle`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.send.settle"));
  } catch (error) {
    return failure(error);
  }
}
