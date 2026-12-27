import { readOutFile } from "@/domains/messages/outgoing-files";
import { AppError } from "@/lib/errors";
import { failure, uuidParam } from "@/server/http";
import { mediaResponse } from "@/server/media-response";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/reponse/fichier/:id — l'aperçu d'une pièce jointe à une réponse, tant que SYLAS la garde. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const file = await readOutFile(getPool(), getKeyring(), { fileId: uuidParam((await params).id) });
    if (!file) throw new AppError("NOT_FOUND", "Ce fichier n'est plus dans SYLAS.");
    return mediaResponse(request, file);
  } catch (error) {
    return failure(error);
  }
}
