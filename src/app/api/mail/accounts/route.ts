import { mailConnectSchema, startMailConnection } from "@/connectors/mail-accounts";
import { publicUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/mail/accounts { provider, label, contextId, connectorId? } —
 * commence le branchement d'une boîte : rend l'adresse d'autorisation de
 * Google ou Microsoft (PKCE, état à usage unique, 10 minutes). Le retour
 * arrive sur /api/mail/oauth/retour.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, mailConnectSchema);
    const { authorizeUrl } = await startMailConnection(getPool(), getKeyring(), input, new URL("/api/mail/oauth/retour", publicUrl()).href);
    return json({ authorizeUrl });
  } catch (error) {
    return failure(error);
  }
}
