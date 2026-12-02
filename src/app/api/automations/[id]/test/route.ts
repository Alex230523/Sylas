import { testAutomation } from "@/automations/engine";
import { weatherBaseUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getKeyring, getLogger, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/automations/:id/test — « Tester » : essai à blanc. La règle dit
 * ce qu'elle ferait (sur son dernier événement, ou maintenant pour une règle
 * programmée), sans rien écrire ni appeler l'IA.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const deps = { ai: { keyring: getKeyring() }, weather: { baseUrl: weatherBaseUrl() }, logger: getLogger() };
    return json({ result: await testAutomation(getPool(), deps, id, "owner", requestMeta(request)) });
  } catch (error) {
    return failure(error);
  }
}
