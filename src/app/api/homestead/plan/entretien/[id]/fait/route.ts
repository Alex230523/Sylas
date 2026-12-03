import { markMaintenanceDone } from "@/domains/homestead/maintenance";
import { assertSameOrigin, failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/plan/entretien/:id/fait — « c'est fait » : note la date et ferme la tâche ouverte. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    await markMaintenanceDone(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
