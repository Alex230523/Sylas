import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/medical/appointments/:id { reason, notes } — ce qui a été dit — `health.appointment.update`
 * DELETE /api/medical/appointments/:id — retire le rendez-vous du dossier (l'événement de l'agenda reste) — `health.appointment.delete`
 * Connexion récente dans les deux cas (l'action l'exige).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.appointment.update", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.appointment.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
