import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/messages/medias/transcription { entryId, index } — réessayer le texte d'un vocal (`messages.transcript.retry`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.transcript.retry"));
  } catch (error) {
    return failure(error);
  }
}
