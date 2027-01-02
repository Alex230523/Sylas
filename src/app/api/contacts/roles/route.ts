import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/roles — { personId, typeId, contextId? } : un lien ou un rôle de la personne (`crm.role.add`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.role.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
