import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/budget/fixed-costs/:id (montant, suspendu…) — `budget.fixed_cost.update`
 * DELETE /api/budget/fixed-costs/:id — `budget.fixed_cost.delete`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "budget.fixed_cost.update", (patch) => ({ id, patch }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "budget.fixed_cost.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
