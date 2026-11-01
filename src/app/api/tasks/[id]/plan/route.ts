import { planTaskInCalendar, planTaskSchema } from "@/automations/plan-task";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/tasks/:id/plan { date, time, durationMinutes?, calendarId? } —
 * place la tâche dans un créneau : événement dans Apple Calendar + lien + jour prévu.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const slot = await readJson(request, planTaskSchema);
    const result = await planTaskInCalendar(getPool(), id, slot, "owner");
    return json({ task: result.task, event: result.event }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
