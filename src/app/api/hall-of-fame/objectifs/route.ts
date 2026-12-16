import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/hall-of-fame/objectifs — ajoute un objectif de l'année. Action `hof.goal.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "hof.goal.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
