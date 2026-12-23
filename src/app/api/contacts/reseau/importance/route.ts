import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/reseau/importance { group, dimension, importance | null } — action `crm.network.importance`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.network.importance"));
  } catch (error) {
    return failure(error);
  }
}
