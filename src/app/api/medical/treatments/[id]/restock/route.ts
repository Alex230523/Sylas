import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/treatments/:id/restock { quantity } — « J'ai racheté » (connexion récente). Action `health.treatment.restock`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.treatment.restock", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
