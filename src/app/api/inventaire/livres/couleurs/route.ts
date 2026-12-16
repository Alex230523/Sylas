import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/livres/couleurs { colors } — couleurs des dos calculées par le navigateur. Action `inventory.book.spine_colors`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.book.spine_colors", (body) => body, { maxBytes: 64 * 1024 }));
  } catch (error) {
    return failure(error);
  }
}
