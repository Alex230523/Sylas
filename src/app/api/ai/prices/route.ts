import { modelPriceSchema, updateModelPrice } from "@/ai/prices";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/ai/prices { model, inputUsd, outputUsd, cacheWriteUsd, cacheReadUsd, checkedOn } — prix d'un modèle connu. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, modelPriceSchema);
    await updateModelPrice(getPool(), input, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
