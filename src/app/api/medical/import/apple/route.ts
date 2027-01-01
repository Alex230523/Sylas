import { APPLE_EXPORT_BATCH_MAX_BYTES } from "@/actions/health";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/medical/import/apple { apply, payload } — un lot de l'export complet de l'app Santé d'Apple
 * (connexion récente). L'export lui-même reste sur l'appareil : le navigateur l'ouvre, garde ce que SYLAS suit et
 * envoie par lots, au format de Health Auto Export. `apply: false` vérifie sans rien garder. La réponse ne porte
 * que des nombres. Action `health.apple_export.import`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const receipt = await ownerAction(request, "health.apple_export.import", (body) => body, { maxBytes: APPLE_EXPORT_BATCH_MAX_BYTES });
    return json({
      workouts: receipt.workouts,
      metrics: receipt.metrics,
      observations: receipt.observations,
      ignored: receipt.ignored,
      alreadyThere: receipt.alreadyThere,
    });
  } catch (error) {
    return failure(error);
  }
}
