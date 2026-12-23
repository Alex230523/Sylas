import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/liens { of, other, typeId, startedOn?, endedOn? } — déclarer un lien (action `crm.relation.declare`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.relation.declare"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
