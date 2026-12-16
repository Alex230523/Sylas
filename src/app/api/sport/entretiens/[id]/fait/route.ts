import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/entretiens/:id/fait — « C'est fait » : le compteur repart de zéro, la tâche de rappel ouverte est cochée. Action `sport.maintenance_done`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.maintenance_done", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
