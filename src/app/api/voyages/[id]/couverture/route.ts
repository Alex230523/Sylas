import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/voyages/:id/couverture { assetId } — la photo de couverture du voyage. Action `travel.cover.set`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "travel.cover.set", (body) => ({ ...(body as object), tripId: id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
