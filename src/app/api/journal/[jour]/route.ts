import { AppError } from "@/lib/errors";
import { isLocalDate } from "@/lib/time";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT /api/journal/:jour { text?, mood? } — écrit l'entrée d'un jour (texte
 * chiffré, humeur 1 à 5). Pas de jour à venir. La réponse ne renvoie pas le
 * texte : l'écran le relit lui-même. Action `journal.entry.save`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ jour: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const { jour } = await params;
    if (!isLocalDate(jour)) throw new AppError("NOT_FOUND", "jour invalide");
    const entry = await ownerAction(request, "journal.entry.save", (body) => ({ day: jour, entry: body }));
    return json({ id: entry.id, day: entry.day, mood: entry.mood, writtenAt: entry.writtenAt });
  } catch (error) {
    return failure(error);
  }
}
