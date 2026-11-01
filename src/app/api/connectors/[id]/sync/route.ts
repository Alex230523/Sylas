import { requestSync } from "@/connectors/store";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/connectors/:id/sync — « Synchroniser maintenant ».
 * Le web ne synchronise pas lui-même : il dépose la demande, le worker la
 * traite dans la minute (une seule synchronisation à la fois par connecteur).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await requestSync(getPool(), id, "owner");
    return json({ ok: true }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
