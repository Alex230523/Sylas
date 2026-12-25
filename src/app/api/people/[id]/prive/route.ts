import { readPrivate } from "@/domains/crm/person-secrets";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/people/:id/prive — notes privées et comptes masqués (quatre derniers caractères) ; connexion récente. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOwnerApi(request, { recentAuth: true });
    const id = uuidParam((await params).id);
    return json(await readPrivate(getPool(), getKeyring(), id));
  } catch (error) {
    return failure(error);
  }
}
