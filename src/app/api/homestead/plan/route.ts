import { terrainSchema, updateTerrain } from "@/domains/homestead/plan";
import { loadPlanView } from "@/domains/homestead/plan-view";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/homestead/plan — tout le plan 3D ; PATCH — le terrain (dimensions, contours, position, nord, besoin de chaleur). */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    return json(await loadPlanView(getPool()));
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, terrainSchema);
    await updateTerrain(getPool(), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
