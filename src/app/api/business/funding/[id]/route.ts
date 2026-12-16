import { archiveFunding, fundingPatchSchema, updateFunding } from "@/domains/business/business";
import { assertSameOrigin, failure, json, readJson, requestMeta, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/business/funding/:id — modifie un sponsor ou un subside. DELETE /api/business/funding/:id — sort un sponsor ou un subside de la liste (la ligne reste archivée). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const patch = await readJson(request, fundingPatchSchema);
    await updateFunding(getPool(), id, patch, "owner", requestMeta(request));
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
    await archiveFunding(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
