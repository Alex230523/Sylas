import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/maison/favori { entityId, favorite } — épingle un appareil en tête de la page Maison. Action `home.favorite.set`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "home.favorite.set");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
