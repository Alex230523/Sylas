import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/task-templates — ajoute un modèle de tâches. Action `tasks.template.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ template: await ownerAction(request, "tasks.template.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
