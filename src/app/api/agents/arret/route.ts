import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/agents/arret { paused } — arrêt général des agents, ou reprise (action `agents.pause`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "agents.pause");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
