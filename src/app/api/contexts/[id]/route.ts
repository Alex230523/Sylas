import { contextUpdateSchema, updateContext } from "@/lib/contexts/contexts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/contexts/:id — renomme, recolore, réordonne ou archive un contexte. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, contextUpdateSchema);
    return json({ context: await updateContext(getPool(), id, input, "owner") });
  } catch (error) {
    return failure(error);
  }
}
