import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/documents/:id/personnes { index, inICloud } — ajoute aux contacts une personne citée par le
 * document lu (ou retrouve sa fiche) et la relie au document. Action `documents.person.add`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const documentId = uuidParam((await params).id);
    return json(await ownerAction(request, "documents.person.add", (body) => ({ ...(body as object), documentId })));
  } catch (error) {
    return failure(error);
  }
}
