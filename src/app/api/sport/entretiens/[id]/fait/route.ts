import { markMaintenanceDone } from "@/domains/sport/equipment";
import { getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/entretiens/:id/fait — « C'est fait » : le compteur repart de zéro, la tâche de rappel ouverte est cochée. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const pool = getPool();
    const { taskItemId } = await markMaintenanceDone(pool, id, "owner");
    if (taskItemId) {
      const task = await getTask(pool, taskItemId);
      if (task && task.status !== "done" && task.status !== "cancelled") await setTaskStatus(pool, taskItemId, "done", "owner");
    }
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
