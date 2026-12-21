import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/fils/lecture — lu jusqu'à un message, ou non lu ; vers la source seulement quand tout le fil est lu (`messages.thread.read`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.read"));
  } catch (error) {
    return failure(error);
  }
}
