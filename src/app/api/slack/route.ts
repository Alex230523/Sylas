import { connectSlack, slackConnectSchema } from "@/connectors/slack-accounts";
import { slackApiUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/slack { token } — branche Slack (lot 20) : le jeton utilisateur
 * est essayé avant d'être gardé, chiffré. Connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, slackConnectSchema);
    return json(await connectSlack(getPool(), getKeyring(), input, "owner", requestMeta(request), { apiUrl: slackApiUrl() }), {
      status: 201,
    });
  } catch (error) {
    return failure(error);
  }
}
