import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/consommables — suit un consommable. Action `inventory.consumable.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.consumable.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
