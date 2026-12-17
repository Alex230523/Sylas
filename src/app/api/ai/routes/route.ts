import { routeInputSchema, saveRoute } from "@/ai/routing";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/ai/routes { purpose, primary, fallback } — le modèle d'un usage et
 * son secours (lot 18) ; `primary: null` revient au modèle Claude de l'usage.
 * La politique des données s'applique quand même à chaque appel.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    await saveRoute(getPool(), await readJson(request, routeInputSchema), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
