import { obtainSchema, obtainWish } from "@/domains/inventory/wishes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/envies/:id/obtenue — « Je l'ai » : l'envie est obtenue, et l'objet rejoint l'inventaire (au choix). */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, obtainSchema, 4096);
    return json(await obtainWish(getPool(), id, input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
