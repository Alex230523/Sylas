import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/documents/:id/couverture/nature — contrat ou avenant (`{ kind }`) (connexion récente). Action `documents.coverage.kind`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json((await ownerAction(request, "documents.coverage.kind", (body) => ({ ...(body as object), documentId }))) ?? { ok: true });
  } catch (error) {
    return failure(error);
  }
}
