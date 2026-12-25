import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/souhaits — ajoute un souhait de voyage : le lieu et son détail (`travel.wish.create`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "travel.wish.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
