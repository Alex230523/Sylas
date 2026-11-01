import { createLocalEvent, eventInputSchema } from "@/domains/calendar/events";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/calendar/events — crée un événement ; visible tout de suite dans
 * SYLAS, il part vers Apple Calendar dans les secondes qui suivent (worker).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, eventInputSchema);
    return json({ event: await createLocalEvent(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
