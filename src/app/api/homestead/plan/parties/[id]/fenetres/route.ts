import { panesSchema, resetPanes, savePanes } from "@/domains/homestead/plan";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/homestead/plan/parties/:id/fenetres — retient la place des fenêtres ; DELETE — les remet à leur place par défaut. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const input = await readJson(request, panesSchema);
    await savePanes(getPool(), id, input);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    await resetPanes(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
