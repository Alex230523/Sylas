import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/reseau/proximite { personId, level: 1–5 | null } — action `crm.network.proximity`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.network.proximity"));
  } catch (error) {
    return failure(error);
  }
}
