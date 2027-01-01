import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/agenda/lieux — ajoute un lieu fréquent. Action `calendar.place.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "calendar.place.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
