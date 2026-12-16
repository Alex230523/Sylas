import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/business/allowance-caps { year, kind, yearlyCapEur, dailyCapEur?, source } — plafond d'une année (indexé chaque 1er janvier). Action `business.allowance_cap.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "business.allowance_cap.save");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
