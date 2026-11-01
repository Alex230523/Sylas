import { connectICloud, icloudConnectSchema } from "@/connectors/calendar-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/calendar/connect/icloud { username, password, serverUrl? } —
 * essaie les identifiants (identifiant Apple + mot de passe d'application),
 * puis les enregistre chiffrés et lance la première synchronisation.
 * Connexion récente exigée : ce sont des identifiants d'accès.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, icloudConnectSchema);
    return json(await connectICloud(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
