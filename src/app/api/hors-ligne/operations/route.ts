import { applyOfflineOperations, offlineBatchSchema } from "@/actions/offline";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/hors-ligne/operations { operations: [...] } — le retour du réseau
 * (lot 19) : applique dans l'ordre ce qui a été fait hors ligne et rend, pour
 * chaque opération, « appliquée », « conflit » ou « refusée ». Rejouer le même
 * envoi ne refait rien.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { operations } = await readJson(request, offlineBatchSchema, 1024 * 1024);
    const results = await applyOfflineOperations(getPool(), operations, requestMeta(request), { keyring: getKeyring });
    return json({ results });
  } catch (error) {
    return failure(error);
  }
}
