import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/:id/payee — note la facture payée dans SYLAS (plan unique 21). Statut local :
 * aucun virement, aucune transaction. Action `mail.bill.mark_paid`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const payment = await ownerAction(request, "mail.bill.mark_paid", () => ({ id }));
    return json({ ok: true, payment });
  } catch (error) {
    return failure(error);
  }
}
