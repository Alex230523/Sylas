import { z } from "zod";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/slack/attentes/:id { action: "ignorer" | "tache" } — un message
 * Slack qui attend Alex : l'ignorer (`slack.waiting.dismiss`) ou en faire une
 * tâche (`slack.waiting.to_task`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = decodeURIComponent((await params).id);
    const action = z.enum(["ignorer", "tache"]).parse(new URL(request.url).searchParams.get("action"));
    const result =
      action === "ignorer"
        ? await ownerAction(request, "slack.waiting.dismiss", () => ({ id }))
        : await ownerAction(request, "slack.waiting.to_task", () => ({ id }));
    return json(result);
  } catch (error) {
    return failure(error);
  }
}
