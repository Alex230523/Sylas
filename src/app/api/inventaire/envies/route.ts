import { createWish, wishInputSchema } from "@/domains/inventory/wishes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/envies — une envie de la wishlist. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, wishInputSchema);
    return json({ id: await createWish(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
