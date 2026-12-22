import { listVersions } from "@/domains/mail/draft-versions";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/mails/redaction/:id/versions — l'historique d'un brouillon : heure, origine, nature de chaque version. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    return json({ versions: await listVersions(getPool(), uuidParam((await params).id)) });
  } catch (error) {
    return failure(error);
  }
}
