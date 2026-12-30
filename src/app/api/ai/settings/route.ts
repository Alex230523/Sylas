import { aiSettingsPatchSchema, updateAiSettings } from "@/ai/settings";
import { clearWeatherCache } from "@/domains/assistant/weather";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/ai/settings { weather?, readIdentityDocuments? } — lieu de la météo ; lecture des papiers d'identité par Claude. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const patch = await readJson(request, aiSettingsPatchSchema);
    // Laisser partir les papiers d'identité chez Claude lève une protection : connexion récente, comme pour le coffre.
    await requireOwnerApi(request, { recentAuth: patch.readIdentityDocuments === true });
    await updateAiSettings(getPool(), patch, "owner", requestMeta(request));
    if (patch.weather) clearWeatherCache();
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
