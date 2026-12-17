import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/sport/treks/:id — sépare le trek en jours simples (`sport.trek.split`) ; les séances restent. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.trek.split", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
