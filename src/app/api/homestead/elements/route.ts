import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/elements — ajoute un élément. Action `homestead.element.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.element.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
