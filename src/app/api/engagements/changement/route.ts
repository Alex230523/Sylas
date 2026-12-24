import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/engagements/changement — appliquer à l'agenda ou ignorer un changement annoncé. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "engagements.change"));
  } catch (error) {
    return failure(error);
  }
}
