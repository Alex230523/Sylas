import { z } from "zod";
import { assetIdSchema, setTripCover } from "@/domains/travel/photos";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/voyages/:id/couverture { assetId } — choisit la photo de couverture parmi celles du voyage. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { assetId } = await readJson(request, z.object({ assetId: assetIdSchema }));
    await setTripCover(getPool(), id, assetId, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
