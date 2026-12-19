import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/concentration { taskId?, minutes } — commence une séance de concentration (plan unique
 * 24) ; une séance encore ouverte est close comme remplacée. Action `tasks.focus.start`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const session = await ownerAction(request, "tasks.focus.start");
    return json({ session });
  } catch (error) {
    return failure(error);
  }
}
