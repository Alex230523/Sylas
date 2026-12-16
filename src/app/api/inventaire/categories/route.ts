import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/categories — ajoute une catégorie. Action `inventory.category.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.category.create", (body) => body, { maxBytes: 1024 }), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
