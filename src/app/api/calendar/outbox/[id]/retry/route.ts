import { retryOutboxEntry } from "@/domains/calendar/outbox";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/calendar/outbox/:id/retry — relance un envoi vers Apple Calendar passé « en échec ». */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await retryOutboxEntry(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
