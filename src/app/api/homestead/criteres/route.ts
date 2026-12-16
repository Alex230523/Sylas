import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/homestead/criteres — critères de recherche d'un terrain. Action `homestead.criteria.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "homestead.criteria.save");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
