import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/fils/classement — favori ou épinglage d'une conversation (`messages.thread.flag`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.flag"));
  } catch (error) {
    return failure(error);
  }
}
