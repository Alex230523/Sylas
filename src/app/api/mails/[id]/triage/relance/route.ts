import { requeueTriage } from "@/domains/mail/triage";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/mails/:id/triage/relance — remet un mail « en échec » ou « ignoré » dans la file du tri. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await requeueTriage(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
