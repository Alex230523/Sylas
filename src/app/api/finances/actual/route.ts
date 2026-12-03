import { actualFollowSchema, followActualBudgets } from "@/connectors/finance-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/finances/actual { serverUrl?, publicUrl?, password, budgets: [{ syncId, contextId, encryptionPassword? }] }
 * Suit un ou plusieurs budgets d'Actual (un connecteur chacun), après avoir
 * essayé le mot de passe. Connexion récente : ce sont des secrets.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, actualFollowSchema);
    return json(await followActualBudgets(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
