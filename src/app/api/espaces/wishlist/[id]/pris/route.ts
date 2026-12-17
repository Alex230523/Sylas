import { memberAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * POST /api/espaces/wishlist/:id/pris — un proche dit « déjà pris » pour
 * cette envie (`wishlist.reserve`) ; DELETE — il la rend (`wishlist.release`).
 * Espace « Wishlist » en écriture. Alex ne voit jamais ce qui est pris.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const wishId = uuidParam((await params).id);
    await memberAction(request, "wishlist.reserve", () => ({ wishId }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const wishId = uuidParam((await params).id);
    await memberAction(request, "wishlist.release", () => ({ wishId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
