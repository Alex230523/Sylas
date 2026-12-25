import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/details { personId, id?, field, value, detail?, isPrimary? } — action `crm.fact.save`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.fact.save"));
  } catch (error) {
    return failure(error);
  }
}
