import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/medical/slots { date, time } — « C'est pris » pour tout un créneau,
 * depuis le cockpit ou la page des prises. Session seulement : aucun nom lu
 * ni renvoyé, seulement le nombre de prises notées. Action `health.slot.confirm`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.slot.confirm"));
  } catch (error) {
    return failure(error);
  }
}
