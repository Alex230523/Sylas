import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/envies — ajoute une envie. Action `inventory.wish.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.wish.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
