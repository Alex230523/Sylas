import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/homestead/plan/parties/:id/etageres — disposition des étagères d'un meuble. Action `homestead.shelves.layout`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "homestead.shelves.layout", (layout) => ({ id, layout }), { maxBytes: 1024 }));
  } catch (error) {
    return failure(error);
  }
}
