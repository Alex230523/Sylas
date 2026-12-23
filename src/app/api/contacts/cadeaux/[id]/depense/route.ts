import { z } from "zod";
import { giftExpenseCandidates } from "@/domains/crm/gifts";
import { isModuleEnabled } from "@/lib/modules/settings";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET — dépenses déjà relevées qui pourraient correspondre (lecture seule) ; POST { expenseId } — en relier une, ou null (`crm.gift.expense`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const body = z.strictObject({ expenseId: z.unknown() });

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    // Finances éteint : rien à relier, et rien n'est lu.
    const on = await isModuleEnabled(pool, "finances");
    return json({ expenses: on ? await giftExpenseCandidates(pool, id) : [] });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.gift.expense", (raw) => ({ id, ...body.parse(raw) })));
  } catch (error) {
    return failure(error);
  }
}
