import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/planifier — planifie une séance dans l'agenda (une fois, ou chaque semaine). Action `sport.session.plan`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.session.plan"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
