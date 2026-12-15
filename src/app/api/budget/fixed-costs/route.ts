import { createFixedCost, fixedCostSchema } from "@/domains/budget/budget";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/budget/fixed-costs { label, kind, monthlyEur } — ajoute un coût fixe (TTC, par mois). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, fixedCostSchema);
    const id = await createFixedCost(getPool(), input, "owner", requestMeta(request));
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
