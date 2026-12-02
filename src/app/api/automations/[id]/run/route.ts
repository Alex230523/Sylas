import { requestRuleRun } from "@/automations/store";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/automations/:id/run — « Lancer maintenant » : le worker la fait tourner dans la minute. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await requestRuleRun(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true }, { status: 202 });
  } catch (error) {
    return failure(error);
  }
}
