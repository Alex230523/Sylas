import { deadlineInputSchema, deleteDeadline, saveDeadline } from "@/domains/tasks/deadlines";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT    /api/recurring-deadlines/:id — remplace l'échéance
 * DELETE /api/recurring-deadlines/:id — la supprime (les tâches déjà créées restent)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, deadlineInputSchema);
    return json({ deadline: await saveDeadline(getPool(), id, input) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await deleteDeadline(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
