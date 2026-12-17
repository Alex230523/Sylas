import { offlineSnapshot } from "@/domains/offline/snapshot";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/hors-ligne/donnees — ce que le navigateur garde pour travailler
 * sans réseau (lot 19) : tâches actives, agenda des 30 jours, notes récentes.
 * Jamais mis en cache par le service worker ni par un intermédiaire : la
 * copie hors ligne est chiffrée par la page elle-même.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    return json(await offlineSnapshot(getPool()));
  } catch (error) {
    return failure(error);
  }
}
