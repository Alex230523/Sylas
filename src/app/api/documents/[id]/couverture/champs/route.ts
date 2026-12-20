import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/documents/:id/couverture/champs — corrige ou saisit une valeur (`{ field, value }`) (connexion récente). Action `documents.coverage.field.set`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json(
      (await ownerAction(request, "documents.coverage.field.set", (body) => ({ ...(body as object), documentId }))) ?? { ok: true },
    );
  } catch (error) {
    return failure(error);
  }
}
