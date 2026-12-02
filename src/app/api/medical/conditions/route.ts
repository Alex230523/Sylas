import { saveCondition, conditionInputSchema } from "@/domains/health/records";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/medical/conditions — nouveau problème de santé (connexion récente). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, conditionInputSchema);
    return json({ id: await saveCondition(getPool(), getKeyring(), null, input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
