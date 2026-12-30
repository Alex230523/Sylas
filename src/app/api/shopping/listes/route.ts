import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/shopping/listes { name } — crée une liste de courses (un magasin). Action `health.shopping.list.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.shopping.list.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
