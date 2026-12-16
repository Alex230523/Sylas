import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/finances/reglages — classement par Claude (seuil, plafond) et intervalle de la synchro bancaire. Action `finances.settings.update`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    return json(await ownerAction(request, "finances.settings.update"));
  } catch (error) {
    return failure(error);
  }
}
