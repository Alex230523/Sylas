import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/documents/:id/couverture/annexe-tache — tâche pour demander l'annexe citée (`{ label }`) (connexion récente). Action `documents.coverage.annex_task`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json(
      (await ownerAction(request, "documents.coverage.annex_task", (body) => ({ ...(body as object), documentId }))) ?? { ok: true },
    );
  } catch (error) {
    return failure(error);
  }
}
