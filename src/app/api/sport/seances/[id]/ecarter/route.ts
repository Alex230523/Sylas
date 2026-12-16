import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/seances/:id/ecarter — écarte une séance détectée. Action `sport.workout.dismiss`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.workout.dismiss", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
