import { readMedia } from "@/domains/messages/medias";
import { AppError } from "@/lib/errors";
import { failure, uuidParam } from "@/server/http";
import { mediaResponse } from "@/server/media-response";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/medias/:id[?telecharger] — une pièce déjà apportée. Le type vient des octets ; ce qui n'est ni image,
 * ni son, ni vidéo se télécharge toujours. Les intervalles servent au lecteur audio et vidéo (Safari les exige).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const media = await readMedia(getPool(), getKeyring(), id);
    if (!media) throw new AppError("NOT_FOUND", "Cette pièce n'est plus dans SYLAS : redemande-la.");
    return mediaResponse(request, media);
  } catch (error) {
    return failure(error);
  }
}
