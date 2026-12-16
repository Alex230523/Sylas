import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/calendar/outbox/:id/retry — relance un envoi vers Apple Calendar passé « en échec ». Action `calendar.outbox.retry`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "calendar.outbox.retry", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
