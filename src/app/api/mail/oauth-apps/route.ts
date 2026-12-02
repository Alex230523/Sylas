import { oauthAppInputSchema, saveOAuthApp } from "@/connectors/oauth";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/mail/oauth-apps { provider, clientId, clientSecret, secretExpiresOn? } —
 * enregistre l'application OAuth (Google Cloud ou Microsoft Entra) qui permet
 * de brancher les boîtes. Secret chiffré ; connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, oauthAppInputSchema);
    await saveOAuthApp(getPool(), getKeyring(), input, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
