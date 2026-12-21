import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/annuaire — grille ou liste, tri, colonnes, champs des cartes (`crm.directory.settings`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.directory.settings"));
  } catch (error) {
    return failure(error);
  }
}
