import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/objectifs/apprendre/:id/etapes — ajoute une étape au plan. Action `objectives.learning_step.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const goalId = uuidParam((await params).id);
    return json(await ownerAction(request, "objectives.learning_step.add", (body) => ({ ...(body as object), goalId })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
