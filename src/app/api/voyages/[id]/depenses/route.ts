import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/:id/depenses { transactionId } — relie une dépense au voyage. Action `travel.expense.link`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "travel.expense.link", (body) => ({ ...(body as object), tripId: id }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
