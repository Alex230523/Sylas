import { connectHomeAssistant, disconnectHomeAssistant, homeAssistantConnectSchema } from "@/connectors/home-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/maison/home-assistant { baseUrl, publicUrl?, token } — branche Home
 * Assistant après avoir essayé le jeton (connexion récente : c'est un secret) ;
 * DELETE — le débranche (le jeton et la copie de la maison sont effacés).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, homeAssistantConnectSchema);
    return json(await connectHomeAssistant(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    await disconnectHomeAssistant(getPool(), "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
