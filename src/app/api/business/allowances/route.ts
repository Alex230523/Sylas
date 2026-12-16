import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/business/allowances { kind, day, amountEur, contextId?, note? } — note une journée défrayée (alerte à 80 % et 95 % du plafond). Action `business.allowance.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const id = await ownerAction(request, "business.allowance.create");
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
