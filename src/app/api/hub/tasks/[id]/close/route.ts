import { requestTaskClose } from "@/domains/hub/close";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/hub/tasks/:id/close — « Fermer dans l'app » : la validation
 * d'Alex. La fermeture part vers l'application par sa boîte d'envoi, avec
 * une clé d'idempotence (jamais deux fois).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await requestTaskClose(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
