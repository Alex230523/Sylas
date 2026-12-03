import { actualPasswordSchema, updateActualPassword } from "@/connectors/finance-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/finances/actual/mot-de-passe { password } — nouveau mot de passe d'Actual, essayé puis recopié dans chaque budget suivi. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, actualPasswordSchema);
    return json(await updateActualPassword(getPool(), getKeyring(), input, "owner", requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
