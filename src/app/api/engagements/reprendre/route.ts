import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/engagements/reprendre { id } — une promesse ignorée est proposée de nouveau. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "engagements.commitment.restore"));
  } catch (error) {
    return failure(error);
  }
}
