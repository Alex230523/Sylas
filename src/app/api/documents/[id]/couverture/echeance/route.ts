import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/documents/:id/couverture/echeance — pose la fin de couverture vérifiée comme échéance du document (connexion récente). Action `documents.coverage.apply_end`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json((await ownerAction(request, "documents.coverage.apply_end", () => ({ documentId }))) ?? { ok: true });
  } catch (error) {
    return failure(error);
  }
}
