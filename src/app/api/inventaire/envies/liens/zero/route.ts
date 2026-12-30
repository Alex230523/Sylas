import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/envies/liens/zero — efface ce que les visiteurs ont coché, sans le rendre. Action `inventory.wishlist.claims.reset`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "inventory.wishlist.claims.reset", () => ({}), { maxBytes: 64 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
