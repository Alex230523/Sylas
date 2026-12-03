import { detachDocument } from "@/domains/inventory/objects";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/inventaire/objets/:id/documents/:documentId — délie le document (il reste dans Documents). */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, documentId } = await params;
    await detachDocument(getPool(), id, documentId, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
