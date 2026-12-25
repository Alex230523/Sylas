import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/lieux/:id/visites — note une visite passée, un jour ou une période (`travel.place.visit`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "travel.place.visit", (visit) => ({ id, visit })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
