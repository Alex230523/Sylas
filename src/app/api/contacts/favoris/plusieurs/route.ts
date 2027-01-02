import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/favoris/plusieurs — { ids, value } : l'étoile pour une sélection (`crm.favorite.set_many`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.favorite.set_many"));
  } catch (error) {
    return failure(error);
  }
}
