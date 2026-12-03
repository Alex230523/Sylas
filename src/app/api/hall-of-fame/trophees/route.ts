import { createTrophy, trophyInputSchema } from "@/domains/halloffame/trophies";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/hall-of-fame/trophees — un trophée d'Alex (permis, diplôme, sommet…). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, trophyInputSchema);
    return json({ id: await createTrophy(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
