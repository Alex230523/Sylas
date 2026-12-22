import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/resume/lu — { entryIds } : marque lus les messages du lot présenté, jamais ceux arrivés depuis (`messages.recap.read`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.recap.read"));
  } catch (error) {
    return failure(error);
  }
}
