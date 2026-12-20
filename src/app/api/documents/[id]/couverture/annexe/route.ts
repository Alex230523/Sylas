import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/documents/:id/couverture/annexe — relie l'annexe d'assurance (`{ annexDocumentId }`, null pour la détacher) (connexion récente). Action `documents.coverage.annex`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json((await ownerAction(request, "documents.coverage.annex", (body) => ({ ...(body as object), documentId }))) ?? { ok: true });
  } catch (error) {
    return failure(error);
  }
}
