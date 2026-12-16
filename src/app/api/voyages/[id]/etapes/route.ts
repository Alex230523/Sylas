import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/:id/etapes — ajoute une étape. Action `travel.stop.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.stop.add", (stop) => ({ tripId: id, stop })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
