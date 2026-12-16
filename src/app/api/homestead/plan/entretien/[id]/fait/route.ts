import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/entretien/:id/fait — l'entretien est fait. Action `homestead.maintenance.done`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.maintenance.done", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
