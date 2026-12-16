import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/sport/rotation/:id — modifie la séance type (`sport.routine.update`) ; DELETE — la retire (`sport.routine.archive`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.routine.update", (routine) => ({ id, routine }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.routine.archive", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
