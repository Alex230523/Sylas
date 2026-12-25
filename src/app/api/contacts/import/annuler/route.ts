import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/import/annuler { id } — action `crm.contacts.undo_import`. Rien n'est supprimé dans iCloud. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.contacts.undo_import"));
  } catch (error) {
    return failure(error);
  }
}
