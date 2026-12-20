import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST   /api/documents/:id/couverture/proposition — l'assurance relevée devient une couverture à confirmer — `documents.coverage.hint.accept`
 * DELETE /api/documents/:id/couverture/proposition — l'écarter — `documents.coverage.hint.dismiss`
 * Connexion récente (plan unique 38).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    await ownerAction(request, "documents.coverage.hint.accept", () => ({ documentId }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    await ownerAction(request, "documents.coverage.hint.dismiss", () => ({ documentId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
