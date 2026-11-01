import { categoryCreateSchema, createCategory } from "@/domains/tasks/categories";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/task-categories { id, label } — ajoute une catégorie au menu déroulant des tâches. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, categoryCreateSchema);
    return json({ category: await createCategory(getPool(), input) }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
