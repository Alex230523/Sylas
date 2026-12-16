import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/conditions — nouveau problème de santé (connexion récente). Action `health.condition.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.condition.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
