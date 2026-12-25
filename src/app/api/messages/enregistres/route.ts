import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/enregistres { entryId, saved } — enregistrer une bulle ou la retirer (`messages.entry.save`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.entry.save"));
  } catch (error) {
    return failure(error);
  }
}
