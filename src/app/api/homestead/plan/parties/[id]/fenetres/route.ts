import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/homestead/plan/parties/:id/fenetres — retient la place des fenêtres (`homestead.panes.save`) ; DELETE — les remet en place (`homestead.panes.reset`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.panes.save", (panes) => ({ id, panes }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.panes.reset", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
