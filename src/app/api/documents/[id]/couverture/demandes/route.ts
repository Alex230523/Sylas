import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/documents/:id/couverture/demandes — ouvre une demande de remboursement, sans rien envoyer (connexion récente). Action `documents.claim.create`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json(
      (await ownerAction(request, "documents.claim.create", (body) => ({ ...(body as object), coverageDocumentId: documentId }))) ?? {
        ok: true,
      },
    );
  } catch (error) {
    return failure(error);
  }
}
