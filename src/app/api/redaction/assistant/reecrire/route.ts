import { AppError } from "@/lib/errors";
import { rewritePassage, rewriteInputSchema } from "@/domains/writing/assist";
import { allowRequest } from "@/server/rate-limit";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/redaction/assistant/reecrire { op, text, language, tone?, target?, consent } — réécriture d'un passage.
 * Seul le passage choisi part, après l'accord d'Alex ; rien n'est gardé ni appliqué : l'écran montre la proposition.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    if (!allowRequest("writing:rewrite", 20, 60_000)) throw new AppError("RATE_LIMITED", "trop de demandes à l'assistant en une minute");
    const input = await readJson(request, rewriteInputSchema);
    return json(await rewritePassage(getPool(), { keyring: getKeyring() }, input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
