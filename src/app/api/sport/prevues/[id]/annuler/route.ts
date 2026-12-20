import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/prevues/:id/annuler { scope } — annule la séance prévue (ou la suite de sa série). Action `sport.session.cancel`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "sport.session.cancel", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}
