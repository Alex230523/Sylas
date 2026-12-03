import { createOrganization, organizationInputSchema } from "@/domains/crm/organizations";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/organizations — crée une organisation (ou retrouve celle de ce nom). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, organizationInputSchema);
    return json({ organization: await createOrganization(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
