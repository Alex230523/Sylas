import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/parties/:id/niveaux { direction } — ajoute un étage ou un sous-sol. Action `homestead.level.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "homestead.level.add", (body) => ({ ...(body as object), id })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
