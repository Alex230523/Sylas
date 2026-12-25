import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/prive/operations { personId, transactionIds, decision } — relier, écarter ou dissocier, action `crm.private.operations`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.private.operations"));
  } catch (error) {
    return failure(error);
  }
}
