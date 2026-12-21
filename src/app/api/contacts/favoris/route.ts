import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/favoris — { id, value } : épingle ou retire un favori de l'annuaire (`crm.favorite.set`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.favorite.set"));
  } catch (error) {
    return failure(error);
  }
}
