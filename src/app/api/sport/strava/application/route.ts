import { saveStravaApp, stravaAppInputSchema } from "@/connectors/sport-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/sport/strava/application { clientId, clientSecret } — l'application
 * Strava d'Alex (strava.com/settings/api). Secret chiffré ; connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, stravaAppInputSchema);
    await saveStravaApp(getPool(), getKeyring(), input, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
