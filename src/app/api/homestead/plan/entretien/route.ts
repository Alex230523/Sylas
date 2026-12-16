import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/entretien — ajoute un entretien. Action `homestead.maintenance.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.maintenance.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
