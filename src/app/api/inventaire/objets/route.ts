import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/objets — ajoute un objet. Action `inventory.object.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.object.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
