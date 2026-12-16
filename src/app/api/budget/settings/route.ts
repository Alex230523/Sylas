import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/budget/settings { monthlyCapEur?, aiCapEur?, usdEurRate?, aiVatRate? } — plafonds du budget (ADR 0044). Action `budget.settings.update`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    return json({ settings: await ownerAction(request, "budget.settings.update") });
  } catch (error) {
    return failure(error);
  }
}
