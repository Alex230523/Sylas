import { returnFailure } from "@/connectors/oauth-return";
import { finishStravaConnection } from "@/connectors/sport-accounts";
import { publicUrl } from "@/lib/env";
import { requestMeta } from "@/server/http";
import { getKeyring, getLogger, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/sport/strava/retour?code&state&scope — retour de Strava après
 * l'autorisation d'Alex. L'état (à usage unique) relie ce retour à la demande
 * faite dans SYLAS ; les jetons sont échangés puis chiffrés, et Alex revient
 * sur Réglages › Sport avec le résultat.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const back = new URL("/reglages/sport", publicUrl());
  try {
    await requireOwnerApi(request, { recentAuth: true });
    const result = await finishStravaConnection(
      getPool(),
      getKeyring(),
      {
        state: url.searchParams.get("state"),
        code: url.searchParams.get("code"),
        error: url.searchParams.get("error"),
        scope: url.searchParams.get("scope"),
      },
      { redirectUri: new URL("/api/sport/strava/retour", publicUrl()).href, actor: "owner", meta: requestMeta(request) },
    );
    back.searchParams.set("strava", result.profile ? "branche" : "branche-sans-materiel");
  } catch (error) {
    const failure = returnFailure(error);
    if (!failure.expected) getLogger().warn("branchement de Strava en échec", { error: String(error) });
    back.searchParams.set("erreur", failure.message.slice(0, 200));
    if (failure.reconfirm) back.searchParams.set("reconfirmer", "1");
  }
  return Response.redirect(back, 303);
}
