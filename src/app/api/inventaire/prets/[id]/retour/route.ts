import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/prets/:id/retour — note le retour du prêt. Action `inventory.loan.close`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "inventory.loan.close", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
