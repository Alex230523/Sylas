import { createFunding, fundingSchema } from "@/domains/business/business";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/business/funding { contextId, kind, name, amountEur, … } — ajoute un sponsor ou un subside. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, fundingSchema);
    const id = await createFunding(getPool(), input, "owner", requestMeta(request));
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
