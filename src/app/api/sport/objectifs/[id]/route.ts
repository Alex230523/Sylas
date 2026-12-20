import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/sport/objectifs/:id { status?, title?, eventName?, raceOn?, distanceKm?, targetMinutes?, steps?, hallOfFame? } (`sport.goal.update`) ; DELETE — le retire (`sport.goal.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const result = await ownerAction(request, "sport.goal.update", (body) => ({ ...(body as object), id }));
    return json({ ok: true, ...result });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.goal.remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
