import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/voyages/lieux/:id/souhait/liens/:lien — retire un lien de ce souhait (`travel.wish.link.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; lien: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id, lien } = await params;
    const input = { id: uuidParam(id), linkId: uuidParam(lien) };
    await ownerAction(request, "travel.wish.link.remove", () => input);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
