import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/messages/resume/vu — { until } : le résumé affiché, réussi et visible ; le repère avance jusqu'à la fin de ce lot (`messages.recap.seen`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.recap.seen"));
  } catch (error) {
    return failure(error);
  }
}
