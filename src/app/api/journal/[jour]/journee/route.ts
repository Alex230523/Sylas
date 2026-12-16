import { AppError } from "@/lib/errors";
import { isLocalDate } from "@/lib/time";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/journal/:jour/journee — « Mettre à jour la journée » : SYLAS photographie à nouveau ce jour-là. Action `journal.day.capture`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ jour: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { jour } = await params;
    if (!isLocalDate(jour)) throw new AppError("NOT_FOUND", "jour invalide");
    return json(await ownerAction(request, "journal.day.capture", () => ({ day: jour })));
  } catch (error) {
    return failure(error);
  }
}
