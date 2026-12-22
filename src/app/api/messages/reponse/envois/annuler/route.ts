import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/envois/annuler — annule un envoi pas encore parti, texte remis dans le brouillon (`messages.send.withdraw`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.send.withdraw"));
  } catch (error) {
    return failure(error);
  }
}
