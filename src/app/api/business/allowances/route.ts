import { createAllowance, allowanceSchema } from "@/domains/business/business";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/business/allowances { kind, day, amountEur, contextId?, note? } — note une journée défrayée (alerte à 80 % et 95 % du plafond). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, allowanceSchema);
    const id = await createAllowance(getPool(), input, "owner", requestMeta(request));
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
