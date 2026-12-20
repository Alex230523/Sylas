import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/documents/:id/couverture/avenant — rattache l'avenant à un contrat (`{ baseDocumentId }`, null pour le détacher) (connexion récente). Action `documents.coverage.link`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json((await ownerAction(request, "documents.coverage.link", (body) => ({ ...(body as object), documentId }))) ?? { ok: true });
  } catch (error) {
    return failure(error);
  }
}
