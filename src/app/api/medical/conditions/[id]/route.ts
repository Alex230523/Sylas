import { deleteCondition, saveCondition, conditionInputSchema } from "@/domains/health/records";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT    /api/medical/conditions/:id — modifie un problème de santé (connexion récente)
 * DELETE /api/medical/conditions/:id — le retire du dossier (connexion récente)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    const input = await readJson(request, conditionInputSchema);
    await saveCondition(getPool(), getKeyring(), id, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    await deleteCondition(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
