import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/voyages/:id/etapes/:etapeId { move } ou { arriveOn, leaveOn, notes } (`travel.stop.update`) ; DELETE — retire l'étape (`travel.stop.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; etapeId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const etapeId = uuidParam(p.etapeId);
    await ownerAction(request, "travel.stop.update", (change) => ({ tripId: id, stopId: etapeId, change }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const etapeId = uuidParam(p.etapeId);
    await ownerAction(request, "travel.stop.remove", () => ({ tripId: id, stopId: etapeId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
