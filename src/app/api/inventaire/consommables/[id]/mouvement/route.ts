import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/consommables/:id/mouvement — entamer une unité (-1) ou noter un rachat. Action `inventory.consumable.move`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "inventory.consumable.move", (move) => ({ id, move }), { maxBytes: 1024 }));
  } catch (error) {
    return failure(error);
  }
}
