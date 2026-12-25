import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/reseau/disposition { places: [{ personId, position: { x, y } | null }] } — action `crm.network.arrange`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.network.arrange"));
  } catch (error) {
    return failure(error);
  }
}
