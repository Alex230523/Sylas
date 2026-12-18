import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/imports/amazon/ignorer-tout — ranger tous les articles qui restent à trier (`inventory.amazon.ignore`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "inventory.amazon.ignore", () => ({ everything: true })));
  } catch (error) {
    return failure(error);
  }
}
