import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/budget/fixed-costs { label, kind, monthlyEur } — ajoute un coût fixe (TTC, par mois). Action `budget.fixed_cost.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "budget.fixed_cost.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
