import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/logements — range un objet ou un consommable dans un logement. Action `inventory.lodging.set`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "inventory.lodging.set", undefined, { maxBytes: 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
