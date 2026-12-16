import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages — crée un voyage. Action `travel.trip.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "travel.trip.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
