import { addMaintenance, maintenanceInputSchema } from "@/domains/sport/equipment";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/entretiens { equipmentId, label, intervalKm, lastDoneOn?, lastDoneKm? } — un entretien à suivre. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, maintenanceInputSchema);
    return json({ id: await addMaintenance(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
