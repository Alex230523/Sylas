import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/:id/compagnons — note un accompagnant (tout le voyage, ou une étape). Action `travel.companion.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.companion.add", (companion) => ({ tripId: id, companion })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
