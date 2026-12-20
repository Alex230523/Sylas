import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/medical/emergency-contacts/:id — numéro préféré, lien ou fiche — `health.emergency_contact.update`
 * DELETE /api/medical/emergency-contacts/:id — retire le contact (la fiche reste dans Contacts) — `health.emergency_contact.delete`
 * Connexion récente dans les deux cas.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.emergency_contact.update", (contact) => ({ id, contact }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.emergency_contact.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
