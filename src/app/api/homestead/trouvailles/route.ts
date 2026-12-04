import { captureFind, quickAddSchema } from "@/domains/homestead/finds";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/homestead/trouvailles — le champ unique (Homestead, palette) :
 * { input } = un lien, une phrase, ou les deux. La trouvaille arrive « à
 * trier » ; un lien déjà connu rend la trouvaille existante.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, quickAddSchema, 16 * 1024);
    const result = await captureFind(getPool(), input, "app", "owner");
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
