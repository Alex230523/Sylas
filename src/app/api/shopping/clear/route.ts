import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/shopping/clear { list? } — vide les articles cochés : tous, ou ceux d'une liste (`a-ranger` ou son identifiant). Action `health.shopping.clear`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.shopping.clear"));
  } catch (error) {
    return failure(error);
  }
}
