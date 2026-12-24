import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/devices/erase { source, origin } — effacer toutes les mesures reçues d'un appareil (connexion récente). Action `health.device.erase_data`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.device.erase_data"));
  } catch (error) {
    return failure(error);
  }
}
