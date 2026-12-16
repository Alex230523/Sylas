import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/medical/profile — fiche de base de la santé (connexion récente). Action `health.profile.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "health.profile.save");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
