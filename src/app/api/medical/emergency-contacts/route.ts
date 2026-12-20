import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/emergency-contacts — ajoute un contact d'urgence (connexion récente). Action `health.emergency_contact.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.emergency_contact.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
