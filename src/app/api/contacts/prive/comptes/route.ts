import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/prive/comptes { personId, id?, holder, bank?, iban, bic?, currency } — connexion récente, action `crm.private.bank`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.private.bank"));
  } catch (error) {
    return failure(error);
  }
}
