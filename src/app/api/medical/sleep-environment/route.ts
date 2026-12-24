import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/medical/sleep-environment { enabled, entityIds } — nuits et air de la chambre (connexion récente). Action `health.sleep_environment.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "health.sleep_environment.save");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
