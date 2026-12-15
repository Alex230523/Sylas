import { deleteFixedCost, fixedCostPatchSchema, updateFixedCost } from "@/domains/budget/budget";
import { assertSameOrigin, failure, json, readJson, requestMeta, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/budget/fixed-costs/:id (montant, suspendu…) et DELETE — un coût fixe du budget. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const patch = await readJson(request, fixedCostPatchSchema);
    await updateFixedCost(getPool(), id, patch, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    await deleteFixedCost(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
