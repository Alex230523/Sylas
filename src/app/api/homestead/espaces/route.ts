import { createSpace, spaceInputSchema } from "@/domains/homestead/spaces";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/espaces — un espace du Homestead (poulailler, potager, spa…). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, spaceInputSchema);
    return json({ id: await createSpace(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
