import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/fils/categories — catégories d'une conversation entière (`messages.thread.categories`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.categories"));
  } catch (error) {
    return failure(error);
  }
}
