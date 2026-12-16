import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/livres/genres { books } — accepte les genres proposés. Action `inventory.book.genres`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.book.genres", (body) => body, { maxBytes: 128 * 1024 }));
  } catch (error) {
    return failure(error);
  }
}
