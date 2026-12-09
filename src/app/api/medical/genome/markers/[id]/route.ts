import { deleteGenomeMarker } from "@/domains/health/dossier";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/medical/genome/markers/:id — ne plus suivre un marqueur (connexion récente). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    await deleteGenomeMarker(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
