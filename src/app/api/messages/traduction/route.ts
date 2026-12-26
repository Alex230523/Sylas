import { translateEntries, translateEntriesInput } from "@/domains/messages/translations";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";
import { messageTranslator } from "@/server/translation";

/** POST /api/messages/traduction — des messages d'une conversation, en français, par le traducteur local. Rien n'est écrit. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const translator = await messageTranslator();
    const input = await readJson(request, translateEntriesInput, 4096);
    const messages = await translateEntries(getPool(), getKeyring(), translator, input);
    return json({ messages }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
