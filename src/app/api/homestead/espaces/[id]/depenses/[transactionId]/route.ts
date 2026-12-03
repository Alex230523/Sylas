import { unlinkSpaceTransaction } from "@/domains/homestead/spaces";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/homestead/espaces/:id/depenses/:transactionId — délie la dépense (la transaction reste dans les Finances). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; transactionId: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, transactionId } = await params;
    await unlinkSpaceTransaction(getPool(), id, transactionId, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
