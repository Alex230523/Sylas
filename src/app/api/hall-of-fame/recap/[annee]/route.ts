import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/hall-of-fame/recap/:annee { frameText } — le texte du cadre de l'année réécrit par Alex (vide : celui de SYLAS). Action `hof.recap.frame_text`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ annee: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const { annee } = await params;
    const year = Number(annee);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new AppError("NOT_FOUND", "année inconnue");
    await ownerAction(request, "hof.recap.frame_text", (body) => ({ ...(body as object), year }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
