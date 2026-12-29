import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/objectifs/apprendre — ajoute une compétence ou un domaine à apprendre. Action `objectives.learning.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "objectives.learning.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
