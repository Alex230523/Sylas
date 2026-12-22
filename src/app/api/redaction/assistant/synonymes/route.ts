import { AppError } from "@/lib/errors";
import { suggestSynonyms, synonymsInputSchema } from "@/domains/writing/assist";
import { allowRequest } from "@/server/rate-limit";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/redaction/assistant/synonymes { word, sentence, consent } — synonymes d'un mot dans sa phrase.
 * Seul le passage choisi part, après l'accord d'Alex ; rien n'est gardé ni appliqué : l'écran montre la proposition.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    if (!allowRequest("writing:synonyms", 20, 60_000)) throw new AppError("RATE_LIMITED", "trop de demandes à l'assistant en une minute");
    const input = await readJson(request, synonymsInputSchema);
    return json(await suggestSynonyms(getPool(), { keyring: getKeyring() }, input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
