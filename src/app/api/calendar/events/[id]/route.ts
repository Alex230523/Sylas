import { deleteLocalEvent, deleteOccurrence, eventPatchSchema, occurrenceDeleteSchema, updateLocalEvent } from "@/domains/calendar/events";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/calendar/events/:id — modifie l'événement (série : titre, lieu, notes seulement)
 * DELETE /api/calendar/events/:id — le supprime (dans Apple Calendar aussi ; série entière)
 * DELETE /api/calendar/events/:id?occurrence=<début ISO>&portee=this|following|all — une date d'une série,
 *        cette date et les suivantes, ou toute la série
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const patch = await readJson(request, eventPatchSchema);
    return json({ event: await updateLocalEvent(getPool(), id, patch, "owner") });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const query = new URL(request.url).searchParams;
    if (query.has("occurrence")) {
      const input = occurrenceDeleteSchema.parse({ occurrence: query.get("occurrence"), scope: query.get("portee") });
      return json(await deleteOccurrence(getPool(), id, input, "owner"));
    }
    await deleteLocalEvent(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
