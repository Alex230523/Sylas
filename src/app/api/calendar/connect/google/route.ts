import { googleCalendarConnectSchema, startGoogleCalendarConnection } from "@/connectors/google-accounts";
import { publicUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/calendar/connect/google { contextId?, connectorId? } — commence le
 * branchement d'un agenda Google (lot 20) : rend l'adresse d'autorisation de
 * Google, avec la seule portée de l'agenda. Le retour arrive sur
 * /api/mail/oauth/retour, l'adresse déjà déclarée dans Google Cloud pour Gmail.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, googleCalendarConnectSchema);
    const { authorizeUrl } = await startGoogleCalendarConnection(
      getPool(),
      getKeyring(),
      input,
      new URL("/api/mail/oauth/retour", publicUrl()).href,
    );
    return json({ authorizeUrl });
  } catch (error) {
    return failure(error);
  }
}
