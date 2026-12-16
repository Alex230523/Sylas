import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * PUT /api/streameo/profils/:id { userId } — relier ce profil de Streameo à
 * un proche (ou le délier, `userId: null`), lot 16. Action
 * `streameo.profile.assign`, connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = decodeURIComponent((await params).id);
    await ownerAction(request, "streameo.profile.assign", (body) => ({ profileId, userId: (body as { userId?: unknown } | null)?.userId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
