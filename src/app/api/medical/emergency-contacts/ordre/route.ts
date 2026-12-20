import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/medical/emergency-contacts/ordre — nouvel ordre d'appel (connexion récente). Action `health.emergency_contact.reorder`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "health.emergency_contact.reorder");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
