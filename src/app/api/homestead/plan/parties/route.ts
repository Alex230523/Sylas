import { createPart, partInputSchema } from "@/domains/homestead/plan";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/parties — pose une partie sur le plan (et crée son espace si elle se planifie). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, partInputSchema);
    return json({ id: await createPart(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
