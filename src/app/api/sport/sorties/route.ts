import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/sorties — ajoute un modèle de sortie de course. Action `sport.run_template.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.run_template.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
