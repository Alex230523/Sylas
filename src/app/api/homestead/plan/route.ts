import { loadPlanView } from "@/domains/homestead/plan-view";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/homestead/plan — tout le plan 3D ; PATCH — le terrain (dimensions, contours, position, nord, besoin de chaleur ; action `homestead.terrain.update`). */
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
    await ownerAction(request, "homestead.terrain.update");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
