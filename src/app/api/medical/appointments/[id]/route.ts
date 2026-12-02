import { appointmentNotesSchema, deleteAppointment, updateAppointmentNotes } from "@/domains/health/records";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/medical/appointments/:id { reason, notes } — ce qui a été dit (connexion récente)
 * DELETE /api/medical/appointments/:id — retire le rendez-vous du dossier (l'événement de l'agenda reste)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    const input = await readJson(request, appointmentNotesSchema);
    await updateAppointmentNotes(getPool(), getKeyring(), id, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    await deleteAppointment(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
