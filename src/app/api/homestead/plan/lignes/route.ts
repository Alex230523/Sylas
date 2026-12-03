import { createLine, lineInputSchema } from "@/domains/homestead/plan-networks";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/lignes — une rigole, un tuyau, un câble ou un conduit. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, lineInputSchema);
    return json({ id: await createLine(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
