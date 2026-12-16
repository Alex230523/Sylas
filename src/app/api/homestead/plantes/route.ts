import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plantes — ajoute une plante. Action `homestead.plant.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.plant.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
