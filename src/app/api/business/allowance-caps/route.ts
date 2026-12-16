import { allowanceCapSchema, saveAllowanceCap } from "@/domains/business/business";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/business/allowance-caps { year, kind, yearlyCapEur, dailyCapEur?, source } — plafond d'une année (indexé chaque 1er janvier). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, allowanceCapSchema);
    await saveAllowanceCap(getPool(), input, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
