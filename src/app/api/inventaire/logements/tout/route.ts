import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/logements/tout — range ici tout ce qui n'a pas de logement. Action `inventory.lodging.adopt`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.lodging.adopt", undefined, { maxBytes: 1024 }));
  } catch (error) {
    return failure(error);
  }
}
