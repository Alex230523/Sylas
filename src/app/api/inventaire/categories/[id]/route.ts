import { categoryPatchSchema, removeCategory, updateCategory } from "@/domains/inventory/categories";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH /api/inventaire/categories/:id — renomme ou déplace une catégorie ;
 * DELETE — la retire (ses objets remontent d'un niveau, ou vont dans « Autre »).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const input = await readJson(request, categoryPatchSchema, 1024);
    await updateCategory(getPool(), id, input, "owner");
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
    return json(await removeCategory(getPool(), id, "owner"));
  } catch (error) {
    return failure(error);
  }
}
