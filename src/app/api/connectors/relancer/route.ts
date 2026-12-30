import { requestFailedSyncs } from "@/connectors/missed";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/connectors/relancer — « Tout relancer » : dépose une demande de synchronisation pour chaque
 * connecteur en échec. Comme « Synchroniser maintenant » : le worker les traite dans la minute.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const requested = await requestFailedSyncs(getPool(), "owner");
    return json({ ok: true, requested: requested.length }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
