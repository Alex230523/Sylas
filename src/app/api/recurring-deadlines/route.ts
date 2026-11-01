import { deadlineInputSchema, saveDeadline } from "@/domains/tasks/deadlines";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/recurring-deadlines — nouvelle échéance récurrente (première date et rythme saisis par Alex). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, deadlineInputSchema);
    return json({ deadline: await saveDeadline(getPool(), null, input) }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
