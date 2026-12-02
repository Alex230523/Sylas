import { deleteTreatment, treatmentPatchSchema, updateTreatment } from "@/domains/health/treatments";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/medical/treatments/:id — posologie, stock, nom… (connexion récente)
 * DELETE /api/medical/treatments/:id — arrête et archive le traitement (connexion récente)
 * Les réponses ne renvoient jamais le nom : l'écran le relit lui-même.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    const patch = await readJson(request, treatmentPatchSchema);
    await updateTreatment(getPool(), getKeyring(), id, patch, "owner");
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
    await deleteTreatment(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
