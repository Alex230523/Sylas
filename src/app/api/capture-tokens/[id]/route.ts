import { revokeCaptureToken } from "@/domains/tasks/capture";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/capture-tokens/:id — révoque un jeton (le Raccourci qui l'utilise cesse de fonctionner). */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await revokeCaptureToken(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
