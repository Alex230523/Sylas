import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/engagements/decision { entryId, state } — corriger l'état d'une décision. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "engagements.decision"));
  } catch (error) {
    return failure(error);
  }
}
