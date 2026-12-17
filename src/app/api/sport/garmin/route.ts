import { connectGarmin, garminConnectSchema } from "@/connectors/garmin-accounts";
import { garminApiUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/sport/garmin { apiKey } — branche l'API personnelle de Garmin
 * (lot 20) : la clé est essayée avant d'être gardée, chiffrée. Connexion
 * récente exigée.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, garminConnectSchema);
    return json(await connectGarmin(getPool(), getKeyring(), input, "owner", requestMeta(request), { apiUrl: garminApiUrl() }), {
      status: 201,
    });
  } catch (error) {
    return failure(error);
  }
}
