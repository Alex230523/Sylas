import { z } from "zod";
import { deleteTemplate, saveTemplate, setTemplateEnabled, templateInputSchema } from "@/domains/tasks/templates";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT    /api/task-templates/:id — remplace le modèle et ses étapes
 * PATCH  /api/task-templates/:id { enabled } — l'active ou le coupe
 * DELETE /api/task-templates/:id — le supprime (les tâches déjà créées restent)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, templateInputSchema);
    return json({ template: await saveTemplate(getPool(), id, input) });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { enabled } = await readJson(request, z.object({ enabled: z.boolean() }));
    await setTemplateEnabled(getPool(), id, enabled);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await deleteTemplate(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
