import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST /api/mails/redaction/:id/pieces/:pid/supprimer — retirer une pièce ou une image (`mail.compose.detach`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; pid: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const { id, pid } = await params;
    await ownerAction(request, "mail.compose.detach", () => ({ draftId: uuidParam(id), attachmentId: uuidParam(pid) }));
    return json({ removed: true });
  } catch (error) {
    return failure(error);
  }
}
