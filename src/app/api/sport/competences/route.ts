import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/competences — ajoute une compétence. Action `sport.skill.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.skill.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
