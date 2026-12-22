import { AppError } from "@/lib/errors";
import { getVersion } from "@/domains/mail/draft-versions";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/mails/redaction/:id/versions/:vid — une version (objet, document, signature) pour la comparer ou la voir. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; vid: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id, vid } = await params;
    const version = await getVersion(getPool(), uuidParam(id), uuidParam(vid));
    if (!version) throw new AppError("NOT_FOUND", "Cette version n'existe plus.");
    return json({ version });
  } catch (error) {
    return failure(error);
  }
}
