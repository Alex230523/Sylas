import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/fichier/retirer — retire le fichier joint au brouillon (`messages.draft.detach`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.draft.detach"));
  } catch (error) {
    return failure(error);
  }
}
