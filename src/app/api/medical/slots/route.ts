import { confirmSlot, slotInputSchema } from "@/domains/health/intakes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/medical/slots { date, time } — « C'est pris » pour tout un créneau,
 * depuis le cockpit ou la page des prises. Session seulement : aucun nom lu
 * ni renvoyé, seulement le nombre de prises notées.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, slotInputSchema);
    return json({ recorded: await confirmSlot(getPool(), input, "owner") });
  } catch (error) {
    return failure(error);
  }
}
