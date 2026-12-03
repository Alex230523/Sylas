import { actualInspectSchema, inspectActual } from "@/connectors/finance-accounts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/finances/actual/essai { serverUrl?, password } — essaie le mot de
 * passe d'Actual et rend sa version et ses budgets ; rien n'est enregistré.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, actualInspectSchema);
    return json(await inspectActual(getPool(), input));
  } catch (error) {
    return failure(error);
  }
}
