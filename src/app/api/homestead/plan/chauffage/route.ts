import { createHeatOption, heatOptionSchema } from "@/domains/homestead/plan-networks";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/chauffage — une option de chauffage à comparer. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, heatOptionSchema);
    return json({ id: await createHeatOption(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
