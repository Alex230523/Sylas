import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT /api/calendar/events/:id/casquette { contextId } — la casquette choisie par Alex pour ce rendez-vous
 * (`calendar.event.set_context`) ; `null` : sans casquette. Rien ne part vers Apple Calendar.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "calendar.event.set_context", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
