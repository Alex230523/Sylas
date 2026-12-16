import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/seances/:id/confirmer { durationMinutes? } — confirme une séance détectée. Action `sport.workout.confirm`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "sport.workout.confirm", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}
