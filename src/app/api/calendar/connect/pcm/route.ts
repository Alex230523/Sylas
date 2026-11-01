import { connectPcmFeed, pcmConnectSchema } from "@/connectors/calendar-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/calendar/connect/pcm { feedUrl, contextId? } — abonne SYLAS au
 * calendrier de Powerchair Manager (lien d'abonnement personnel, gardé chiffré).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, pcmConnectSchema);
    return json(await connectPcmFeed(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
