import { closeLoan } from "@/domains/inventory/loans";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/prets/:id/retour — le livre ou l'objet est revenu (ou rendu) ; la tâche de rappel se coche. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await closeLoan(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
