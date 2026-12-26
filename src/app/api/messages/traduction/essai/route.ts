import { tryTranslator } from "@/domains/messages/translations";
import { assertSameOrigin, failure, json } from "@/server/http";
import { requireOwnerApi } from "@/server/session";
import { messageTranslator } from "@/server/translation";

/** POST /api/messages/traduction/essai — une phrase inventée, pour savoir si le traducteur local marche (Réglages). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json(await tryTranslator(await messageTranslator()));
  } catch (error) {
    return failure(error);
  }
}
