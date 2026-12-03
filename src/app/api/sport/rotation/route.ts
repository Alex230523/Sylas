import { createRoutine, routineInputSchema } from "@/domains/sport/plan";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/rotation { name, content?, lightContent? } — une séance de plus, au bout de la rotation. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, routineInputSchema);
    return json(await createRoutine(getPool(), input, "owner"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
