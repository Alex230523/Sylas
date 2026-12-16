import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/calendar/events — crée un événement ; visible tout de suite dans
 * SYLAS, il part vers Apple Calendar dans les secondes qui suivent (worker).
 * Action `calendar.event.create`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ event: await ownerAction(request, "calendar.event.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
