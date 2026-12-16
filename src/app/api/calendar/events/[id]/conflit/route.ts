import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/calendar/events/:id/conflit — tranche un conflit avec Apple Calendar :
 * garder sa version (`theirs`) ou reprendre la modification faite dans SYLAS (`mine`).
 * Action `calendar.conflict.resolve`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const eventId = uuidParam((await params).id);
    await ownerAction(request, "calendar.conflict.resolve", (body) => ({ ...(body as object), eventId }), { maxBytes: 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
