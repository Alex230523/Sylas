import { addChecklist } from "@/domains/travel/trips";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages/:id/checklist — ajoute les tâches de la checklist type (celles déjà présentes ne sont pas recréées). */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    return json({ created: await addChecklist(getPool(), id, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
