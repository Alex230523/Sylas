import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/streameo/lectures/:id — oublie une lecture. Action `streameo.watch.forget`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "streameo.watch.forget", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
