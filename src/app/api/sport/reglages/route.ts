import { sportSettingsSchema, updateSportSettings } from "@/domains/sport/plan";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/sport/reglages { trainingWeekdays?, readinessEnabled? } — jours d'entraînement, forme du jour. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, sportSettingsSchema);
    return json(await updateSportSettings(getPool(), input, "owner", requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
