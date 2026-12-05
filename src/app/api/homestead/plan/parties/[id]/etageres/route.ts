import { layoutSchema, setShelfLayout } from "@/domains/homestead/furniture";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/homestead/plan/parties/:id/etageres — redécoupe un meuble (colonnes
 * et étagères). Les cases qui restent gardent leurs livres ; la réponse dit
 * combien de livres ont perdu leur place.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const input = await readJson(request, layoutSchema, 1024);
    return json(await setShelfLayout(getPool(), id, input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
