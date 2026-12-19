import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/concentration/:id/fin { outcome: "done" | "stopped" } — fin explicite de la séance
 * (plan unique 24) ; « done » coche la tâche. Une fin déjà enregistrée ne refait rien. Action
 * `tasks.focus.end`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const result = await ownerAction(request, "tasks.focus.end", (body) => ({ ...(body as object), id }));
    return json(result);
  } catch (error) {
    return failure(error);
  }
}
