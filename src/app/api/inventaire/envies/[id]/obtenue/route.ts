import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/envies/:id/obtenue — l'envie est obtenue (elle peut devenir un objet). Action `inventory.wish.obtain`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "inventory.wish.obtain", (obtained) => ({ id, obtained }), { maxBytes: 4096 }));
  } catch (error) {
    return failure(error);
  }
}
