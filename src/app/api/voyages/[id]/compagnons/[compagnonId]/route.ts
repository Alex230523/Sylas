import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/voyages/:id/compagnons/:compagnonId — retire un accompagnant. Action `travel.companion.remove`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; compagnonId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id, compagnonId } = await params;
    await ownerAction(request, "travel.companion.remove", () => ({ tripId: uuidParam(id), companionId: uuidParam(compagnonId) }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
