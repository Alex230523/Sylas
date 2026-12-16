import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/parties/:id/etapes — ajoute les étapes types (tâches) de la partie. Action `homestead.part.steps`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "homestead.part.steps", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
