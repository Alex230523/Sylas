import { aiSettingsPatchSchema, updateAiSettings } from "@/ai/settings";
import { clearWeatherCache } from "@/domains/assistant/weather";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/ai/settings { monthlyBudgetUsd?, weather? } — plafond mensuel de l'IA, lieu de la météo. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const patch = await readJson(request, aiSettingsPatchSchema);
    await updateAiSettings(getPool(), patch, "owner", requestMeta(request));
    if (patch.weather) clearWeatherCache();
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
