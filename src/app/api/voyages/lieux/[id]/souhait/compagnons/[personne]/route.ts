import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/voyages/lieux/:id/souhait/compagnons/:personne — retire ce compagnon du souhait (`travel.wish.companion.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; personne: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id, personne } = await params;
    const input = { id: uuidParam(id), personId: uuidParam(personne) };
    await ownerAction(request, "travel.wish.companion.remove", () => input);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
