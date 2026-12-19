import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/agenda/chevauchements/proposition — « Ignorer cette proposition » sur Aujourd'hui (plan unique 16)
 *      pour une paire d'occurrences ({ first, second } : leurs clés). Le chevauchement reste signalé ;
 *      pour ne plus le signaler du tout, c'est `POST /api/agenda/chevauchements`. — `calendar.overlap.dismiss_suggestion`
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ pair: await ownerAction(request, "calendar.overlap.dismiss_suggestion") });
  } catch (error) {
    return failure(error);
  }
}
