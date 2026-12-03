import { createMaintenance, maintenanceInputSchema } from "@/domains/homestead/maintenance";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/entretien — une règle d'entretien (au calendrier ou sur un capteur). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, maintenanceInputSchema);
    return json({ id: await createMaintenance(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
