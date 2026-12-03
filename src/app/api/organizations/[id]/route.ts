import { organizationPatchSchema, updateOrganization } from "@/domains/crm/organizations";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/organizations/:id — site, domaine des mails, notes, contexte. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const patch = await readJson(request, organizationPatchSchema);
    return json({ organization: await updateOrganization(getPool(), id, patch, "owner") });
  } catch (error) {
    return failure(error);
  }
}
