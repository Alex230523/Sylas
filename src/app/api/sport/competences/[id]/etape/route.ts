import { setSkillStep, skillStepSchema } from "@/domains/sport/plan";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/sport/competences/:id/etape { step, on? } — dernière étape maîtrisée (une étape franchie est datée). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await setSkillStep(getPool(), id, await readJson(request, skillStepSchema), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
