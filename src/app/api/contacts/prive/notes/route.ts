import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/prive/notes { personId, id?, text } — connexion récente, action `crm.private.note`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.private.note"));
  } catch (error) {
    return failure(error);
  }
}
