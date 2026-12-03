import { addShoppingItem, shoppingInputSchema } from "@/domains/health/shopping";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/shopping { label, quantity? } — ajoute une ligne à la liste de courses. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, shoppingInputSchema);
    return json({ item: await addShoppingItem(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
