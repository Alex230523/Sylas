import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/links/:id — défait un lien entre deux éléments (journal d'audit compris). Action `items.unlink`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "items.unlink", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
