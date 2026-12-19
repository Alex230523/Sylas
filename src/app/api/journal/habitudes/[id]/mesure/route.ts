import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT /api/journal/habitudes/:id/mesure { day, value } ou { day, time } — note la mesure d'un jour
 * (pages, minutes, heure du dernier écran ; plan unique 23). `value: null` l'efface. Action `journal.habit.measure`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const result = await ownerAction(request, "journal.habit.measure", (measure) => ({ id, measure }));
    return json(result);
  } catch (error) {
    return failure(error);
  }
}
