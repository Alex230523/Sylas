import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/envies/liens — crée un lien de partage de la wishlist ; le jeton n'est rendu qu'ici. Action `inventory.wishlist.link.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.wishlist.link.create", undefined, { maxBytes: 1024 }), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
