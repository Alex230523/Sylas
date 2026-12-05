import { categoryInputSchema, createCategory } from "@/domains/inventory/categories";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/categories — ajoute une catégorie d'objets, ou une sous-catégorie (lot 12B). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, categoryInputSchema, 1024);
    return json({ id: await createCategory(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
