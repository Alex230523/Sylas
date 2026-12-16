import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/chauffage — ajoute une option de chauffage. Action `homestead.heat.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "homestead.heat.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
