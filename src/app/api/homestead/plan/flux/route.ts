import { createFlow, flowInputSchema } from "@/domains/homestead/plan-networks";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/flux — ce qu'une partie consomme, produit ou stocke. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, flowInputSchema);
    return json({ id: await createFlow(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
