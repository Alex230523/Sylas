import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/parties — ajoute une partie au plan. Action `homestead.part.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.part.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
