import { createGoal, goalInputSchema } from "@/domains/sport/goals";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/objectifs — objectif de volume (séances, km, heures sur une période) ou course datée. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, goalInputSchema);
    return json({ id: await createGoal(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
