import { z } from "zod";
import { listNotifications, markRead } from "@/lib/notifications/notifications";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET   /api/notifications            — dernières notifications
 * PATCH /api/notifications { ids } | { all: true } — marque comme lues
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    return json({ notifications: await listNotifications(getPool(), { limit: 50 }) });
  } catch (error) {
    return failure(error);
  }
}

const bodySchema = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.uuid()).min(1).max(200) })]);

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const body = await readJson(request, bodySchema);
    const updated = await markRead(getPool(), "all" in body ? "all" : body.ids);
    return json({ updated });
  } catch (error) {
    return failure(error);
  }
}
