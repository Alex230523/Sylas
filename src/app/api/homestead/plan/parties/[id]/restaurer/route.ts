import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/plan/parties/:id/restaurer — remet une partie retirée. Action `homestead.part.restore`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.part.restore", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
