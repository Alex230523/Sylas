import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/rotation/:id/dupliquer — duplique la séance type à la fin de la rotation. Action `sport.routine.duplicate`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "sport.routine.duplicate", () => ({ id })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
