import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/conseils { weekStart, lines } — inscrit la semaine vérifiée dans l'agenda (`sport.coach.apply`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.coach.apply"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
