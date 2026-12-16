import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/calendars/:id { contextId?, syncEnabled?, isDefault? } — réglages d'un calendrier. Action `calendar.calendar.update`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    return json({ calendar: await ownerAction(request, "calendar.calendar.update", (settings) => ({ id, settings })) });
  } catch (error) {
    return failure(error);
  }
}
