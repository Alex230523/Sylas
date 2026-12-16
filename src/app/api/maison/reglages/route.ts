import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/maison/reglages — scènes des règles, boîtes et texte de la réponse automatique. Action `home.settings.update`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    return json(await ownerAction(request, "home.settings.update"));
  } catch (error) {
    return failure(error);
  }
}
