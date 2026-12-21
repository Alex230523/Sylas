import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/listes/membres — { listId, personIds, remove? } (`crm.list.members`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.list.members"));
  } catch (error) {
    return failure(error);
  }
}
