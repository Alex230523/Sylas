import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/task-categories/:id — renomme, range ou archive la catégorie. Action `tasks.category.update`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    return json({ category: await ownerAction(request, "tasks.category.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}
