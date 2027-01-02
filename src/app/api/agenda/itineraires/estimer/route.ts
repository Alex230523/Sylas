import { AppError } from "@/lib/errors";
import { localDate } from "@/lib/time";
import { estimateRoute, routeEstimateSchema } from "@/domains/calendar/routes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool, getRouteSourceFactory } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/agenda/itineraires/estimer { fromPlaceId, toPlaceId, mode } — demande à Google la durée d'un trajet
 * entre deux lieux fréquents (leurs adresses partent chez Google). Un appel compté dans le quota du mois, sauf si
 * une estimation de moins de trente jours existe. Réservé à Alex : aucune IA ne peut le déclencher (ADR 0086).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, routeEstimateSchema, 1024);
    const create = getRouteSourceFactory();
    if (!create) throw new AppError("UNAVAILABLE", "les itinéraires Google sont coupés sur ce serveur (SYLAS_GOOGLE_ROUTES_URL=off)");
    const result = await estimateRoute(getPool(), getKeyring(), input, "owner", new Date(), localDate(), create);
    return json({ found: Boolean(result.estimate), cached: result.cached, seconds: result.estimate?.seconds ?? null });
  } catch (error) {
    return failure(error);
  }
}
