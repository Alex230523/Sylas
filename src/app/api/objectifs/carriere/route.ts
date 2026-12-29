import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/objectifs/carriere — ajoute un objectif de carrière. Action `objectives.career.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "objectives.career.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
