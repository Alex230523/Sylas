import { createPlant, plantInputSchema } from "@/domains/homestead/plants";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plantes — une plante et ses mois de semis, plantation et récolte. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, plantInputSchema);
    return json({ id: await createPlant(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
