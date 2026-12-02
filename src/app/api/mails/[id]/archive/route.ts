import { queueArchive } from "@/domains/mail/outbox";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/mails/:id/archive — range le mail dans les archives du fournisseur (Gmail, Outlook). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const queued = await queueArchive(getPool(), id, { automatic: false, actor: "owner", meta: requestMeta(request) });
    return json({ ok: true, queued });
  } catch (error) {
    return failure(error);
  }
}
