import { disconnectStrava, startStravaConnection } from "@/connectors/sport-accounts";
import { publicUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/sport/strava — prépare l'aller chez Strava et rend l'adresse où
 * envoyer le navigateur ; DELETE — débranche Strava (accès retiré chez Strava,
 * cache effacé). Connexion récente exigée dans les deux cas.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const redirectUri = new URL("/api/sport/strava/retour", publicUrl()).href;
    return json(await startStravaConnection(getPool(), getKeyring(), redirectUri));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    return json(await disconnectStrava(getPool(), getKeyring(), "owner", requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
