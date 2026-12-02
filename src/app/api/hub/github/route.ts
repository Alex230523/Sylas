import { connectGithub, githubConnectSchema } from "@/connectors/hub-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/hub/github { token, repos } — branche GitHub en lecture seule :
 * le jeton et chaque dépôt sont essayés avant l'enregistrement.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, githubConnectSchema);
    return json(await connectGithub(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
