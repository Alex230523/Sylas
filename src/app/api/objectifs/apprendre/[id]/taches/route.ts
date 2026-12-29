import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/objectifs/apprendre/:id/taches — crée une tâche reliée. Action `objectives.learning_task.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const goalId = uuidParam((await params).id);
    return json(await ownerAction(request, "objectives.learning_task.add", (body) => ({ ...(body as object), goalId })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
