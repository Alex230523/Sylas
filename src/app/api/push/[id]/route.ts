import { audit } from "@/lib/audit/audit";
import { AppError } from "@/lib/errors";
import { deletePushDevice } from "@/lib/notifications/push";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * DELETE /api/push/[id] — retire un appareil abonné depuis un autre appareil
 * (téléphone perdu : docs/runbooks/telephone-perdu.md).
 */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const pool = getPool();
    if (!(await deletePushDevice(pool, id))) throw new AppError("NOT_FOUND");
    await audit(pool, { actor: "owner", action: "notifications.push_unsubscribed", target: id, ...requestMeta(request) });
    return json({ removed: true });
  } catch (error) {
    return failure(error);
  }
}
