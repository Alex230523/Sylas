import { createLifeGoal, lifeGoalInputSchema } from "@/domains/halloffame/goals";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/hall-of-fame/objectifs — un objectif de l'année (pays, voyages, billets, séances…). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, lifeGoalInputSchema);
    return json({ id: await createLifeGoal(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
