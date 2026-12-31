import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/seances-types/:id/charges — écrit dans la séance type les charges proposées par la règle. Action `sport.routine.apply_loads`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "sport.routine.apply_loads", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
