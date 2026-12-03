import { createSkill, skillInputSchema } from "@/domains/sport/plan";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/competences { name, steps, notes? } — une compétence de calisthenics et ses étapes. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, skillInputSchema);
    return json({ id: await createSkill(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
