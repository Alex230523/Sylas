import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/rotation — ajoute une séance type à la rotation. Action `sport.routine.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.routine.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
