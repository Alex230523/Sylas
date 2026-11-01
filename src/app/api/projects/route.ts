import { createProject, projectInputSchema } from "@/domains/tasks/projects";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/projects { title, contextId?, parentProjectId?, notes? } — crée un projet. */
export const dynamic = "force-dynamic";

const bodySchema = projectInputSchema.omit({ source: true, externalId: true });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, bodySchema);
    return json({ project: await createProject(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
