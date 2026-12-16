import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/seances — ajoute une séance faite à la main. Action `sport.workout.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.workout.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
