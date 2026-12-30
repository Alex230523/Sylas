import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/sport/exercices/:id/etoile { starred } — pose ou retire l'étoile d'un exercice (`sport.exercise.star`). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.exercise.star", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
