import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/entretiens — ajoute un entretien à suivre. Action `sport.maintenance.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.maintenance.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
