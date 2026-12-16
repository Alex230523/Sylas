import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/lieux — ajoute un lieu. Action `travel.place.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "travel.place.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
