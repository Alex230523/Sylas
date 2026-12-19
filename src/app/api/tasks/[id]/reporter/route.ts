import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/tasks/:id/reporter { to } — reporte la tâche à ce jour (plan unique 22). Une tâche répétée
 * ne déplace que cette occurrence : la série garde son rythme. Action `tasks.postpone`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    const task = await ownerAction(request, "tasks.postpone", (body) => ({ ...(body as object), id }));
    return json({ task });
  } catch (error) {
    return failure(error);
  }
}
