import { mediaSettingsSchema, updateMediaSettings } from "@/domains/streameo/watch";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/streameo/reglages { baseUrl } — l'adresse de Streameo (les liens « Reprendre » sont vérifiés contre elle). */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, mediaSettingsSchema);
    await updateMediaSettings(getPool(), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
