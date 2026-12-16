import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * PUT /api/voyages/:id/proches { userIds } — les proches avec qui ce voyage
 * est partagé (espace « Vacances », lot 16). Action `travel.trip.share`,
 * connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const tripId = uuidParam((await params).id);
    await ownerAction(request, "travel.trip.share", (body) => ({ tripId, userIds: (body as { userIds?: unknown } | null)?.userIds }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
