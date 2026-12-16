import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/:id/checklist — ajoute les tâches de la checklist type (celles déjà présentes ne sont pas recréées). Action `travel.checklist.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.checklist.add", () => ({ tripId: id })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
