import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/messages/releve/rattrapage { hours } — demande à la relève du Mac de relire les dernières heures. Action `messages.relay.catchup`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.relay.catchup"));
  } catch (error) {
    return failure(error);
  }
}
