import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/affiliations { personId, organization, role?, startedOn?, endedOn?, past? } — action `crm.affiliation.declare`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.affiliation.declare"));
  } catch (error) {
    return failure(error);
  }
}
