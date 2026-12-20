import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST   /api/documents/:id/couverture — fiche à remplir à la main (`{ kind }`) — `documents.coverage.manual`
 * DELETE /api/documents/:id/couverture — supprime la fiche, pas le document — `documents.coverage.delete`
 * Connexion récente (zone protégée, plan unique 37).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    await ownerAction(request, "documents.coverage.manual", (body) => ({ ...(body as object), documentId }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    await ownerAction(request, "documents.coverage.delete", () => ({ documentId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
