import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/voyages/lieux/:id/souhait/documents/:document — délie ce document du souhait (`travel.wish.document.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; document: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id, document } = await params;
    const input = { id: uuidParam(id), documentId: uuidParam(document) };
    await ownerAction(request, "travel.wish.document.remove", () => input);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
