import { memberAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * DELETE /api/espaces/streameo/lectures/:id — un proche oublie une lecture
 * d'un de ses profils (`streameo.watch.forget_mine`). Espace « Streameo » en
 * écriture (lot 16).
 */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    await memberAction(request, "streameo.watch.forget_mine", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
