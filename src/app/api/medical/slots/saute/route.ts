import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/medical/slots/saute { date, time } — « Pas ce soir » pour tout un créneau (plan unique 20),
 * depuis la fenêtre d'une prise. Session seulement : aucun nom lu ni renvoyé, seulement le nombre de
 * prises sautées ; une prise déjà notée ne bouge pas. Action `health.slot.skip`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.slot.skip"));
  } catch (error) {
    return failure(error);
  }
}
