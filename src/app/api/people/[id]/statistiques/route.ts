import { relationStats } from "@/domains/crm/relation-stats";
import { isModuleEnabled } from "@/lib/modules/settings";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/people/:id/statistiques — repères de relation, calculés à l'ouverture et jamais gardés. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    return json(await relationStats(pool, id, { messagesOn: await isModuleEnabled(pool, "messages") }));
  } catch (error) {
    return failure(error);
  }
}
