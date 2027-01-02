import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH et DELETE /api/agenda/lieux/:id — modifie ou retire un lieu fréquent (`calendar.place.update`, `.archive`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "calendar.place.update", (patch) => ({ id, patch }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "calendar.place.archive", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
