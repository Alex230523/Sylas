import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/hall-of-fame/bucket-list/:id { done?, title? } — cocher, décocher, renommer (`hof.bucket.update`) ; DELETE — retirer (`hof.bucket.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "hof.bucket.update", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "hof.bucket.remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
