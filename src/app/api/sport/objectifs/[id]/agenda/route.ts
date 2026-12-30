import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/sport/objectifs/:id/agenda { mode: "show" | "hide" | "follow" } — met le jour de la course dans
 * l'agenda, l'en retire, ou prend le jour où le rendez-vous a été déplacé. Action `sport.goal.agenda`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ ok: true, ...(await ownerAction(request, "sport.goal.agenda", (body) => ({ ...(body as object), id }))) });
  } catch (error) {
    return failure(error);
  }
}
