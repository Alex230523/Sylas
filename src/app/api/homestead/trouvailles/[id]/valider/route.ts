import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/homestead/trouvailles/:id/valider — Alex valide (et corrige) le classement proposé. Action `homestead.find.accept`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "homestead.find.accept", (accepted) => ({ id, accepted }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
