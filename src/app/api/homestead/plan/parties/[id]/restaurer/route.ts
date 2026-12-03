import { restorePart } from "@/domains/homestead/plan";
import { assertSameOrigin, failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/parties/:id/restaurer — remet une partie enlevée. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    await restorePart(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
