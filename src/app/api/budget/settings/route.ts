import { budgetSettingsPatchSchema, updateBudgetSettings } from "@/domains/budget/budget";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/budget/settings { monthlyCapEur?, aiCapEur?, usdEurRate?, aiVatRate? } — plafonds du budget (ADR 0044). */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const patch = await readJson(request, budgetSettingsPatchSchema);
    const settings = await updateBudgetSettings(getPool(), patch, "owner", requestMeta(request));
    return json({ settings });
  } catch (error) {
    return failure(error);
  }
}
