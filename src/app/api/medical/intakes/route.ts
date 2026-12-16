import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/medical/intakes { treatmentId, slotAt?, status } — note une prise ou
 * une prise sautée. Session seulement : écrire une prise ne révèle rien.
 * Action `health.intake.record`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "health.intake.record");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
