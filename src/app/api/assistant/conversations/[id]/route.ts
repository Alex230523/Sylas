import { archiveConversation } from "@/domains/assistant/chat";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/assistant/conversations/:id — range la conversation (elle disparaît de la liste). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await archiveConversation(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
