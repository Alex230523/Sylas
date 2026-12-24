import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/engagements/tache { id } — la tâche d'une promesse confirmée, une seule fois. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "engagements.commitment.task"));
  } catch (error) {
    return failure(error);
  }
}
