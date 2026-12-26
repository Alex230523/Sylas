import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/lieux/:id/souhait/compagnons — note une personne du carnet pour ce souhait (`travel.wish.companion.add`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "travel.wish.companion.add", (companion) => ({ id, companion }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
