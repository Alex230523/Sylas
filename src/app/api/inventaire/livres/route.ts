import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/livres — ajoute un livre (ou retrouve celui qui existe). Action `inventory.book.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const result = await ownerAction(request, "inventory.book.create");
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
