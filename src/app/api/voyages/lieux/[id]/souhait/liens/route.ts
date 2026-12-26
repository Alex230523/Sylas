import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/lieux/:id/souhait/liens — garde un lien pour ce souhait (`travel.wish.link.add`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.wish.link.add", (link) => ({ id, link })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
