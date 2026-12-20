import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/remboursements/:id/justificatifs — coche un justificatif (`{ index, done }`) (connexion récente). Action `documents.claim.proof`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "documents.claim.proof", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
