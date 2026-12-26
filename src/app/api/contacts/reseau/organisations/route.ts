import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/reseau/organisations { organizationId, onNetwork } — action `crm.network.organization`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.network.organization"));
  } catch (error) {
    return failure(error);
  }
}
