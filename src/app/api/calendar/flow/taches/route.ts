import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/calendar/flow/taches — range une tâche dans une période de flow, un jour donné (`calendar.flow.assign`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "calendar.flow.assign");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
