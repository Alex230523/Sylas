import { failureDiagnostic } from "@/connectors/mail-failure";
import { pendingPurpose } from "@/connectors/oauth";
import { finishOAuthReturn, OAuthReturnError, returnFailure } from "@/connectors/oauth-return";
import { publicUrl } from "@/lib/env";
import { requestMeta } from "@/server/http";
import { getKeyring, getLogger, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/mail/oauth/retour?code&state — retour de Google ou Microsoft après
 * l'autorisation d'Alex. L'état (à usage unique) relie ce retour à la demande
 * faite dans SYLAS et dit ce qu'elle branche : une boîte mail (Réglages › Mails)
 * ou, depuis le lot 20, un agenda Google (Réglages › Agenda). Les jetons sont
 * échangés puis chiffrés, et Alex revient sur la page d'où il est parti.
 */
export const dynamic = "force-dynamic";

const PAGES = { mail: "/reglages/mails", calendar: "/reglages/agenda", contacts: "/reglages/contacts" } as const;

export async function GET(request: Request) {
  const url = new URL(request.url);
  let back = new URL(PAGES.mail, publicUrl());
  try {
    await requireOwnerApi(request, { recentAuth: true });
    const { purpose, connectorId } = await finishOAuthReturn(
      getPool(),
      getKeyring(),
      { state: url.searchParams.get("state"), code: url.searchParams.get("code"), error: url.searchParams.get("error") },
      { redirectUri: new URL("/api/mail/oauth/retour", publicUrl()).href, actor: "owner", meta: requestMeta(request) },
    );
    back = new URL(PAGES[purpose], publicUrl());
    back.searchParams.set("branche", connectorId);
  } catch (caught) {
    const error = caught instanceof OAuthReturnError ? caught.cause : caught;
    // Refusé avant de lire la demande (session) : elle dit quand même d'où Alex est parti, sans être consommée.
    const purpose =
      caught instanceof OAuthReturnError
        ? caught.purpose
        : await pendingPurpose(getPool(), url.searchParams.get("state")).catch(() => null);
    if (purpose) back = new URL(PAGES[purpose], publicUrl());
    const failure = returnFailure(error);
    // Un échec traduit par mailFailure est « attendu » pour l'écran, mais sa cause reste utile au diagnostic.
    const diagnostic = failureDiagnostic(error);
    if (!failure.expected || diagnostic)
      getLogger().warn("branchement OAuth en échec", { purpose: purpose ?? "inconnu", ...(diagnostic ?? {}) });
    back.searchParams.set("erreur", failure.message.slice(0, 200));
    if (failure.reconfirm) back.searchParams.set("reconfirmer", "1");
  }
  return Response.redirect(back, 303);
}
