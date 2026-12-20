import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/documents/:id/couverture/activer — active une couverture d'employeur aux garanties vérifiées (`{ replaceOther }`) (connexion récente). Action `documents.coverage.activate`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json(
      (await ownerAction(request, "documents.coverage.activate", (body) => ({ ...(body as object), documentId }))) ?? { ok: true },
    );
  } catch (error) {
    return failure(error);
  }
}
