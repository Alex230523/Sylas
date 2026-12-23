import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST { action, personId, … } — activer, reporter, suspendre, reprendre, désactiver ou écarter (`crm.touch.change`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    // Un rappel désactivé ne rend rien : la réponse reste un objet.
    return json({ touch: await ownerAction(request, "crm.touch.change") });
  } catch (error) {
    return failure(error);
  }
}
