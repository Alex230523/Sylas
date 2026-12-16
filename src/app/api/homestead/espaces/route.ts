import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/espaces — ajoute un espace. Action `homestead.space.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.space.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
