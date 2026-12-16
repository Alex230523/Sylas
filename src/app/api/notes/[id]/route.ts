import { NOTE_MAX_BYTES } from "@/actions/notes";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/notes/:id — modifie la note — `notes.note.update`
 * DELETE /api/notes/:id — la retire — `notes.note.remove`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "notes.note.update", (patch) => ({ id, patch }), { maxBytes: NOTE_MAX_BYTES });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "notes.note.remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
