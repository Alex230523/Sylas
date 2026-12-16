import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/inventaire/objets/:id/documents/:documentId — détache le document. Action `inventory.document.detach`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; documentId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const documentId = uuidParam(p.documentId);
    await ownerAction(request, "inventory.document.detach", () => ({ objectId: id, documentId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
