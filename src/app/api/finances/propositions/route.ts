import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/finances/propositions { itemIds } — « Tout valider » (plan unique 22) : accepte la catégorie
 * proposée par Claude pour ces transactions seulement, celles montrées dans la fenêtre « À valider ».
 * Rend le nombre validé et les échecs. Action `finances.suggestion.accept_all`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "finances.suggestion.accept_all"));
  } catch (error) {
    return failure(error);
  }
}
