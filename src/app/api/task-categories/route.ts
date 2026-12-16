import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/task-categories — ajoute une catégorie de tâches. Action `tasks.category.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ category: await ownerAction(request, "tasks.category.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
