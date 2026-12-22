import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/brouillon/supprimer — supprime le brouillon (`messages.draft.delete`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.draft.delete"));
  } catch (error) {
    return failure(error);
  }
}
