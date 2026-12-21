import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST — thème, fond, transparence, menu ; `{ reset: true }` revient aux valeurs de départ. */
export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "appearance.update"));
  } catch (error) {
    return failure(error);
  }
}
