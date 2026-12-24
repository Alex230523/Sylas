import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/voyages/bilan/:annee — garde les choix d'Alex pour le bilan de l'année. Action `travel.year_review.save`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ annee: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const { annee } = await params;
    if (!/^\d{4}$/.test(annee)) throw new AppError("NOT_FOUND", "année introuvable");
    await ownerAction(request, "travel.year_review.save", (review) => ({ year: Number(annee), review }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
