import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/:id/photos — relire les photos du voyage dans Immich (au prochain passage du connecteur). Action `travel.photos.reread`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.photos.reread", () => ({ tripId: id })));
  } catch (error) {
    return failure(error);
  }
}
