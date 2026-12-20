import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/objectifs/:id/resultat { seconds? } — confirme le résultat d'une course (`sport.goal.confirm`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const result = await ownerAction(request, "sport.goal.confirm", (body) => ({ ...(body as object), id }));
    return json(result);
  } catch (error) {
    return failure(error);
  }
}
