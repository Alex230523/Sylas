import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/maison/plan — taille de « Chez moi » (le logement d'aujourd'hui, lot 12). Action `home.plan.update`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "home.plan.update", (body) => body, { maxBytes: 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
