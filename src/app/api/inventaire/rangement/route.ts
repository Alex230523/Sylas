import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/rangement — range un élément sur une étagère (`inventory.shelf.place`) ; DELETE — l'en sort (`inventory.shelf.unplace`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.shelf.place", (body) => body, { maxBytes: 1024 }));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await ownerAction(request, "inventory.shelf.unplace", (body) => body, { maxBytes: 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
