import { disconnectMailAccount, mailAccountPatchSchema, updateMailAccount } from "@/connectors/mail-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/mail/accounts/:id { label?, contextId?, triage?, archiveSinceMonths? }
 * DELETE /api/mail/accounts/:id — débranche la boîte (jetons effacés, archive gardée).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const patch = await readJson(request, mailAccountPatchSchema);
    await updateMailAccount(getPool(), id, patch, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    await disconnectMailAccount(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
