import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/voyages/lieux/:id/couverture { assetId | null } — la couverture du lieu ; `null` : choix automatique. Action `travel.place.cover.set`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "travel.place.cover.set", (body) => ({ assetId: (body as { assetId?: unknown } | null)?.assetId, id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
