import { providerInputSchema, saveProvider } from "@/ai/routing";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/ai/fournisseurs { provider, enabled, categories, baseUrl } — un
 * fournisseur d'IA et les données qu'il peut recevoir (lot 18, ADR 0048).
 * Décider où partent les données demande une connexion récente.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    await saveProvider(getPool(), await readJson(request, providerInputSchema), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
