import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/objets/:id/achat { transactionId } — relie l'achat. Action `inventory.purchase.link`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "inventory.purchase.link", (body) => ({ ...(body as object), objectId: id }), { maxBytes: 1024 });
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
