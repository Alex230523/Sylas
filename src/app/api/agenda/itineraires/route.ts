import { AppError } from "@/lib/errors";
import { localDate } from "@/lib/time";
import { connectRoutes, disconnectRoutes, routesConnectSchema } from "@/domains/calendar/routes";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool, getRouteSourceFactory } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/agenda/itineraires { apiKey, monthlyQuota? } — branche les itinéraires Google après avoir essayé la clé
 * (connexion récente : c'est un secret) ; DELETE — débranche (la clé est effacée). ADR 0086.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, routesConnectSchema, 2048);
    const create = getRouteSourceFactory();
    if (!create) throw new AppError("UNAVAILABLE", "les itinéraires Google sont coupés sur ce serveur (SYLAS_GOOGLE_ROUTES_URL=off)");
    await connectRoutes(getPool(), getKeyring(), input, "owner", localDate(), create, requestMeta(request));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    await disconnectRoutes(getPool(), "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
