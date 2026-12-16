import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/medical/appointments — rendez-vous médical (connexion récente).
 * Avec `calendarTitle`, un événement à ce titre neutre part vers Apple Calendar ;
 * le motif et les notes restent chiffrés dans SYLAS. Action `health.appointment.create`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.appointment.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
