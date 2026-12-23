import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/gestes — les gestes de la liste et des bulles. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.gestures"));
  } catch (error) {
    return failure(error);
  }
}
