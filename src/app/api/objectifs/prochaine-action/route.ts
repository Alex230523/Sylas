import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/objectifs/prochaine-action — pose la prochaine action d'un objectif (une tâche reliée). Action `objectives.next_action.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "objectives.next_action.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
