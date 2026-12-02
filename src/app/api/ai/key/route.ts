import { z } from "zod";
import { setApiKey } from "@/ai/settings";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/ai/key { key } — enregistre la clé API Anthropic (chiffrée) ;
 * { key: null } la retire. Jamais renvoyée ni journalisée. Connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { key } = await readJson(request, z.object({ key: z.string().nullable() }));
    await setApiKey(getPool(), getKeyring(), key, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
