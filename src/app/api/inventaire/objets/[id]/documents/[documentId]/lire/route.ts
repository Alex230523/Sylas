import { fillObjectFromReceipt } from "@/domains/inventory/receipt";
import { assertSameOrigin, failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/inventaire/objets/:id/documents/:documentId/lire — fait lire par Claude le ticket ou la facture (PDF)
 * relié à l'objet, et remplit les champs vides de sa fiche. Connexion récente, comme la lecture d'un document.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; documentId: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const { id, documentId } = await params;
    return json(await fillObjectFromReceipt(getPool(), { keyring: getKeyring() }, uuidParam(id), uuidParam(documentId), "owner"));
  } catch (error) {
    return failure(error);
  }
}
