import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/exercices — ajoute un exercice à la bibliothèque. Action `sport.exercise.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.exercise.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
