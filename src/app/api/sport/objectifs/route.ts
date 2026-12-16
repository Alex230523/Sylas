import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/objectifs — se fixe un objectif. Action `sport.goal.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.goal.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
