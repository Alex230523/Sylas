import { dropInputSchema, sortDrop } from "@/domains/assistant/drop";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/deposer — un texte collé en vrac ; Claude le découpe (sans outil)
 * et SYLAS fait une proposition par élément, à valider dans « À valider ».
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, dropInputSchema, 16_000);
    const result = await sortDrop(getPool(), { keyring: getKeyring() }, input, "owner");
    return json({ proposals: result.proposals.map((p) => ({ id: p.id, summary: p.summary })), skipped: result.skipped });
  } catch (error) {
    return failure(error);
  }
}
