import { saveTemplate, templateInputSchema } from "@/domains/tasks/templates";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/task-templates { name, keywords, contextId?, enabled, steps[] } — nouveau modèle de préparation/suivi. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, templateInputSchema);
    return json({ template: await saveTemplate(getPool(), null, input) }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
