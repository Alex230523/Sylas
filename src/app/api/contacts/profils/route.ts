import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/profils { personId, platform, value, label?, isPrimary? } — action `crm.identity.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.identity.add"));
  } catch (error) {
    return failure(error);
  }
}
