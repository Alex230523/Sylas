import { cancelAwayAndReplies } from "@/connectors/home-away";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * DELETE /api/maison/absence/<voyage> — annule le mode absence d'un voyage :
 * plus aucune scène, et la réponse automatique est coupée dans chaque boîte
 * où elle avait été posée (ce qui échoue est dit, pour le faire à la main).
 */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ tripId: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { tripId } = await params;
    return json(await cancelAwayAndReplies(getPool(), getKeyring(), tripId, "owner"));
  } catch (error) {
    return failure(error);
  }
}
