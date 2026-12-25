import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/voyages/carte/couleurs — choisit les couleurs de la carte, ou revient à celles d'origine (`travel.map.colors`). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    return json(await ownerAction(request, "travel.map.colors"));
  } catch (error) {
    return failure(error);
  }
}
