import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/reponse/brouillon — enregistre le brouillon d'une conversation, à révision (`messages.draft.save`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.draft.save"));
  } catch (error) {
    return failure(error);
  }
}
