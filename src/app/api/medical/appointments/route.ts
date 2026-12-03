import { appointmentInputSchema, createAppointment } from "@/domains/health/records";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/medical/appointments — rendez-vous médical (connexion récente).
 * Avec `calendarTitle`, un événement à ce titre neutre part vers Apple Calendar ;
 * le motif et les notes restent chiffrés dans SYLAS.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, appointmentInputSchema);
    return json({ id: await createAppointment(getPool(), getKeyring(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
