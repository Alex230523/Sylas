import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST /api/mails/signatures/:id/supprimer — supprimer une signature (`mail.signature.delete`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "mail.signature.delete", () => ({ id }));
    return json({ deleted: true });
  } catch (error) {
    return failure(error);
  }
}
