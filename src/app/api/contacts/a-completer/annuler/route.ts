import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/a-completer/annuler { id } — remettre l'ancienne valeur d'un champ (action `crm.change.undo`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.change.undo"));
  } catch (error) {
    return failure(error);
  }
}
