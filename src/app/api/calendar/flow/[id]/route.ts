import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/calendar/flow/:id — modifie la période (`calendar.flow.update`)
 * DELETE /api/calendar/flow/:id — la retire ; ses tâches retournent au carnet (`calendar.flow.archive`)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ block: await ownerAction(request, "calendar.flow.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "calendar.flow.archive", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
