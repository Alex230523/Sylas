import { threadDecisions } from "@/domains/engagements/decisions";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/fils/:id/decisions — l'historique des décisions d'une conversation (Infos → Décisions). Lecture seule. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOwnerApi(request);
    return json(await threadDecisions(getPool(), getKeyring(), uuidParam((await params).id)));
  } catch (error) {
    return failure(error);
  }
}
