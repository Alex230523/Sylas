import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/lieux/:id/fusion — la fiche `otherId` est absorbée par celle-ci, puis retirée (`travel.place.merge`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.place.merge", (merge) => ({ id, merge })));
  } catch (error) {
    return failure(error);
  }
}
