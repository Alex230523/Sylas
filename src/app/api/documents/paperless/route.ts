import { connectPaperless, paperlessConnectSchema } from "@/connectors/documents-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/documents/paperless { baseUrl, publicUrl?, token, contextId? } — branche
 * Paperless-ngx après avoir essayé le jeton (connexion récente : c'est un secret).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, paperlessConnectSchema);
    return json(await connectPaperless(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
