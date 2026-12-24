import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/messages/medias { entryId, index } — demander une pièce d'un message à la relève du Mac (`messages.media.request`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.media.request"));
  } catch (error) {
    return failure(error);
  }
}
