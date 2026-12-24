import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/engagements — répondre à une promesse repérée ou enregistrée (`engagements.commitment`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "engagements.commitment"));
  } catch (error) {
    return failure(error);
  }
}
