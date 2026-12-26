import { translateReply, translateReplyInput } from "@/domains/messages/translations";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";
import { messageTranslator } from "@/server/translation";

/** POST /api/messages/traduction/reponse — la réponse d'Alex dans l'autre langue, à relire. Rien n'est écrit ni envoyé. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const translator = await messageTranslator();
    const input = await readJson(request, translateReplyInput, 32 * 1024);
    return json(await translateReply(getPool(), getKeyring(), translator, input), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
