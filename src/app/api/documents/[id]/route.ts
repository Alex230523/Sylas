import { AppError } from "@/lib/errors";
import { isRecentAuth } from "@/lib/auth/owner";
import { deleteVaultDocument, documentPatchSchema, getDocument, updateDocument } from "@/domains/documents/documents";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/documents/:id — catégorie, dates, rappel, contexte (et titre d'un document du coffre)
 * DELETE /api/documents/:id — efface un document du coffre (fichier compris)
 * Un document du coffre demande une connexion récente ; une fiche Paperless, la session.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const session = await requireOwnerApi(request);
    const { id } = await params;
    const document = await getDocument(getPool(), id);
    if (!document) throw new AppError("NOT_FOUND");
    if (document.storage === "vault" && !isRecentAuth(session.sessionCreatedAt)) throw new AppError("RECENT_AUTH_REQUIRED");
    const patch = await readJson(request, documentPatchSchema);
    await updateDocument(getPool(), getKeyring(), id, patch, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id } = await params;
    await deleteVaultDocument(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
