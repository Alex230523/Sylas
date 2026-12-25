import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/fils/association — associer une conversation au projet proposé, ou écarter la proposition (`messages.thread.associate`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.associate"));
  } catch (error) {
    return failure(error);
  }
}
