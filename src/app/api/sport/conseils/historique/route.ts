import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/sport/conseils/historique { id | "all" } — efface un conseil de l'historique, ou tout. Action `sport.advice.forget`. */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "sport.advice.forget"));
  } catch (error) {
    return failure(error);
  }
}
