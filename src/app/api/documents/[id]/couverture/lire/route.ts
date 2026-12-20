import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/documents/:id/couverture/lire — lit le contrat sur place, sans IA ni envoi (connexion récente). Action `documents.coverage.analyze`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json((await ownerAction(request, "documents.coverage.analyze", () => ({ documentId }))) ?? { ok: true });
  } catch (error) {
    return failure(error);
  }
}
