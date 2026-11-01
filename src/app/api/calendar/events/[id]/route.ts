import { deleteLocalEvent, eventPatchSchema, updateLocalEvent } from "@/domains/calendar/events";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/calendar/events/:id — modifie l'événement (série : titre, lieu, notes seulement)
 * DELETE /api/calendar/events/:id — le supprime (dans Apple Calendar aussi ; série entière)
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
    await deleteLocalEvent(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
