import { restockSchema, restockTreatment } from "@/domains/health/treatments";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/medical/treatments/:id/restock { quantity } — « J'ai racheté » (connexion récente). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    const input = await readJson(request, restockSchema);
    await restockTreatment(getPool(), id, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
