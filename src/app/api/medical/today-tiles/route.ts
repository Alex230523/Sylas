import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/medical/today-tiles { kinds } — les mesures de santé montrées sur Aujourd'hui (connexion récente). Action `health.today_tiles.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "health.today_tiles.save");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
