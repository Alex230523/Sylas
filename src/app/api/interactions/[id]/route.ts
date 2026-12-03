import { deleteInteractionNote } from "@/domains/crm/interactions";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/interactions/:id — retire un échange noté à la main. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await deleteInteractionNote(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
