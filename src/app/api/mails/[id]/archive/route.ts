import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/:id/archive — range le mail dans les archives du fournisseur (Gmail, Outlook). Action `mail.archive`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const { queued } = await ownerAction(request, "mail.archive", () => ({ id }));
    return json({ ok: true, queued });
  } catch (error) {
    return failure(error);
  }
}
