import { categoryUpdateSchema, updateCategory } from "@/domains/tasks/categories";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/task-categories/:id { label?, position?, archived? } */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, categoryUpdateSchema);
    return json({ category: await updateCategory(getPool(), id, input) });
  } catch (error) {
    return failure(error);
  }
}
