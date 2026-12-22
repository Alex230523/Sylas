import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/redaction/:id/supprimer — supprimer le brouillon (`mail.compose.discard`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "mail.compose.discard", () => ({ id }));
    return json({ discarded: true });
  } catch (error) {
    return failure(error);
  }
}
