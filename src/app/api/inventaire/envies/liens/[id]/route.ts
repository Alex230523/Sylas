import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/inventaire/envies/liens/:id — retire un lien de partage. Action `inventory.wishlist.link.revoke`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "inventory.wishlist.link.revoke", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
