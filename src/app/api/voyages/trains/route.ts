import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/trains — ajoute un trajet en train habituel. Action `travel.train_route.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "travel.train_route.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
