import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/shopping/clear — vide les articles cochés. Action `health.shopping.clear`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.shopping.clear", () => ({})));
  } catch (error) {
    return failure(error);
  }
}
