import { appConnectSchema, connectApp } from "@/connectors/hub-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/hub/apps { baseUrl, apiKey, contextId? } — branche une
 * application au méga hub (contrat SYLAS) : SYLAS essaie la clé avant
 * d'enregistrer quoi que ce soit. Connexion récente exigée (clé d'accès).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, appConnectSchema);
    return json(await connectApp(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
