import { createPayout, payoutSchema } from "@/domains/business/business";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/business/payouts { contextId, kind, paidOn, grossEur, withholdingRate, note? } — note un versement reçu. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, payoutSchema);
    const id = await createPayout(getPool(), input, "owner", requestMeta(request));
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
