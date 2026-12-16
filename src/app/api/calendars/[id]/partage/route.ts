import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * PUT /api/calendars/:id/partage { shared } — partager ce calendrier avec les
 * proches qui ont l'espace « Calendrier », ou le reprendre (lot 16). Action
 * `calendar.calendar.share`, connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "calendar.calendar.share", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
