import { rereadTripPhotos } from "@/connectors/photos-accounts";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages/:id/photos — relire les photos du voyage dans Immich (au prochain passage du connecteur). */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    return json(await rereadTripPhotos(getPool(), id, "owner"));
  } catch (error) {
    return failure(error);
  }
}
