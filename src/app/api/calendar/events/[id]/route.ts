import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/calendar/events/:id — modifie l'événement (série : titre, lieu, notes seulement) — `calendar.event.update`
 * DELETE /api/calendar/events/:id — le supprime (dans Apple Calendar aussi ; série entière) — `calendar.event.delete`
 * DELETE /api/calendar/events/:id?occurrence=<début ISO>&portee=this|following|all — une date d'une série,
 *        cette date et les suivantes, ou toute la série — `calendar.occurrence.delete`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ event: await ownerAction(request, "calendar.event.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const query = new URL(request.url).searchParams;
    if (query.has("occurrence")) {
      const occurrence = { id, occurrence: query.get("occurrence"), scope: query.get("portee") };
      return json(await ownerAction(request, "calendar.occurrence.delete", () => occurrence));
    }
    await ownerAction(request, "calendar.event.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
