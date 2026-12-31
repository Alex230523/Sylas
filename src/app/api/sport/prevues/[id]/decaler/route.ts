import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/prevues/:id/decaler { date } — décale la séance prévue et son rendez-vous à ce jour. Action `sport.session.shift`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "sport.session.shift", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}
