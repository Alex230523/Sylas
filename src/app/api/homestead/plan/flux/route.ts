import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/flux — ajoute un flux. Action `homestead.flow.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.flow.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
