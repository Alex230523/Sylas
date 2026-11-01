import { calendarUpdateSchema, updateCalendar } from "@/domains/calendar/calendars";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/calendars/:id { contextId?, syncEnabled?, isDefault? } — réglages d'un calendrier. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, calendarUpdateSchema);
    return json({ calendar: await updateCalendar(getPool(), id, input, "owner", requestMeta(request)) });
  } catch (error) {
    return failure(error);
  }
}
