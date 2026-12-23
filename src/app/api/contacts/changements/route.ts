import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST { personId, field, oldValue, newValue, factOn } — noter un changement (`crm.change.note`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.change.note"));
  } catch (error) {
    return failure(error);
  }
}
