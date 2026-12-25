import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/fils/projets — projets secondaires d'une conversation entière (`messages.thread.projects`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.projects"));
  } catch (error) {
    return failure(error);
  }
}
