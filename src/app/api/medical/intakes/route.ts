import { intakeInputSchema, recordIntake } from "@/domains/health/intakes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/medical/intakes { treatmentId, slotAt?, status } — note une prise ou
 * une prise sautée. Session seulement : écrire une prise ne révèle rien.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, intakeInputSchema);
    await recordIntake(getPool(), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
