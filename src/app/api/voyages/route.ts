import { createTrip, tripInputSchema } from "@/domains/travel/trips";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages — un voyage (daté ou simple idée), avec la checklist type si demandé. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, tripInputSchema);
    return json({ id: await createTrip(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
