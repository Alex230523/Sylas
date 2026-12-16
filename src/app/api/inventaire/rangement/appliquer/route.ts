import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/rangement/appliquer — range toute la bibliothèque selon la proposition. Action `inventory.shelving.apply`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.shelving.apply", (body) => body, { maxBytes: 1024 }));
  } catch (error) {
    return failure(error);
  }
}
