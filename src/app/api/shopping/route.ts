import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/shopping — ajoute un article à la liste des courses. Action `health.shopping.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.shopping.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
