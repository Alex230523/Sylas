import { addRelationship, relationshipInputSchema } from "@/domains/crm/relationships";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/people/:id/relationships { otherId, kind, label? } — relie deux personnes. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, relationshipInputSchema);
    return json({ relationship: await addRelationship(getPool(), id, input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
