import { acceptProposal, acceptSchema } from "@/domains/homestead/finds";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/homestead/trouvailles/:id/valider — sort la trouvaille de « À
 * trier » avec la proposition de Claude, corrigée par Alex au besoin.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const input = await readJson(request, acceptSchema);
    await acceptProposal(getPool(), id, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
