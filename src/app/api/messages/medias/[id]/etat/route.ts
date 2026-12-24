import { mediaFile } from "@/domains/messages/medias";
import { AppError } from "@/lib/errors";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/medias/:id/etat — la pièce demandée est-elle arrivée ? */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const file = await mediaFile(getPool(), uuidParam((await params).id));
    if (!file) throw new AppError("NOT_FOUND", "Cette pièce n'est plus dans SYLAS : redemande-la.");
    return json({ file });
  } catch (error) {
    return failure(error);
  }
}
