import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH /api/concentration/:id { change: "pause" | "resume" | "extend" } — pause, reprise ou
 * « + 10 min » (plan unique 24). Action `tasks.focus.change`.
 */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const session = await ownerAction(request, "tasks.focus.change", (body) => ({ ...(body as object), id }));
    return json({ session });
  } catch (error) {
    return failure(error);
  }
}
