import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/seances/:id/series — note une série faite pendant la séance. Action `sport.set.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const workoutId = uuidParam((await params).id);
    return json(await ownerAction(request, "sport.set.add", (body) => ({ ...(body as object), workoutId })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
