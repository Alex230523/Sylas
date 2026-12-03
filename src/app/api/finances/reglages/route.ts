import { financeSettingsPatchSchema, updateFinanceSettings } from "@/domains/finances/settings";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/finances/reglages — classement par Claude (seuil, plafond) et intervalle de la synchro bancaire. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, financeSettingsPatchSchema);
    return json(await updateFinanceSettings(getPool(), input, "owner", requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
