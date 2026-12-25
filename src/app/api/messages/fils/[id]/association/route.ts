import { suggestProjects } from "@/domains/messages/project-suggest";
import { AppError } from "@/lib/errors";
import { isModuleEnabled } from "@/lib/modules/settings";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/fils/:id/association — les projets auxquels associer cette conversation, avec leurs motifs ; lecture seule. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    if (!(await isModuleEnabled(pool, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
    return json({ projects: await suggestProjects(pool, getKeyring(), id) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
