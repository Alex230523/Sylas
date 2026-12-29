import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/fils/traite — la conversation n'attend plus de réponse (`messages.thread.handled`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.handled"));
  } catch (error) {
    return failure(error);
  }
}
