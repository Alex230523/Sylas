import { customRuleInputSchema, saveCustomRule } from "@/automations/store";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/automations { name, description?, definition } — nouvelle règle « quand… alors… » d'Alex. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, customRuleInputSchema);
    return json({ rule: await saveCustomRule(getPool(), input, "owner", { meta: requestMeta(request) }) }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
