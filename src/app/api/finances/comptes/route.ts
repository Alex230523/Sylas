import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH /api/finances/comptes { connectorId, remoteId, consentGivenOn, consentDays }
 * Date du consentement donné à la banque pour un compte relié (Actual ne la donne pas).
 * Action `finances.account.set_consent`.
 */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    await ownerAction(request, "finances.account.set_consent");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
