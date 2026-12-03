import { z } from "zod";
import { loanInputSchema, openLoan } from "@/domains/inventory/loans";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/prets — prête (ou emprunte) un livre ou un objet ; avec une date de retour, la tâche de rappel naît avec le prêt. */
export const dynamic = "force-dynamic";

const schema = z.object({ itemId: z.uuid() }).and(loanInputSchema);

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { itemId, ...input } = await readJson(request, schema, 4096);
    return json({ id: await openLoan(getPool(), itemId, input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
