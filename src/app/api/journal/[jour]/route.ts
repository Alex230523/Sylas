import { AppError } from "@/lib/errors";
import { isLocalDate } from "@/lib/time";
import { entryInputSchema, saveEntry } from "@/domains/journal/entries";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PUT /api/journal/:jour { text?, mood? } — écrit l'entrée d'un jour (texte
 * chiffré, humeur 1 à 5). Pas de jour à venir. La réponse ne renvoie pas le
 * texte : l'écran le relit lui-même.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ jour: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { jour } = await params;
    if (!isLocalDate(jour)) throw new AppError("NOT_FOUND", "jour invalide");
    const input = await readJson(request, entryInputSchema, 64 * 1024);
    const entry = await saveEntry(getPool(), getKeyring(), jour, input, "owner");
    return json({ id: entry.id, day: entry.day, mood: entry.mood, writtenAt: entry.writtenAt });
  } catch (error) {
    return failure(error);
  }
}
