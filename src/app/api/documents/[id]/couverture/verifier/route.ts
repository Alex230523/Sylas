import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/documents/:id/couverture/verifier — marque une valeur proposée comme vérifiée (`{ field }`) (connexion récente). Action `documents.coverage.field.confirm`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json(
      (await ownerAction(request, "documents.coverage.field.confirm", (body) => ({ ...(body as object), documentId }))) ?? { ok: true },
    );
  } catch (error) {
    return failure(error);
  }
}
