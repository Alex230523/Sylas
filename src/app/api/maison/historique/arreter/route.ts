import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/maison/historique/arreter { entityId, erase } — arrêter l'historique d'un capteur, et l'effacer si `erase`. Action `home.sensor.stop`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "home.sensor.stop");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
