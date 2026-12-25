import { readOperations } from "@/domains/crm/person-operations";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/people/:id/operations — opérations de Finances reliées et proposées, sans aucun IBAN ; connexion récente. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOwnerApi(request, { recentAuth: true });
    const id = uuidParam((await params).id);
    return json(await readOperations(getPool(), getKeyring(), id));
  } catch (error) {
    return failure(error);
  }
}
